#include <af/worker.hpp>
#include <af/motion.hpp>

#include <array>
#include <charconv>
#include <iomanip>
#include <istream>
#include <limits>
#include <locale>
#include <ostream>
#include <sstream>
#include <system_error>

namespace af::worker {
namespace {

using Text = std::string_view;

template<typename T>
bool readNumber(Text token, T& value) noexcept {
    if (token.empty()) {
        return false;
    }
    const char* end = token.data() + token.size();
    const auto [next, error] = std::from_chars(token.data(), end, value);
    return error == std::errc{} && next == end;
}

std::optional<Species> species(Text name) noexcept {
    if (name == "human") return Species::human;
    if (name == "dinosaur") return Species::dinosaur;
    if (name == "crocodile") return Species::crocodile;
    if (name == "cheetah") return Species::cheetah;
    if (name == "giraffe") return Species::giraffe;
    if (name == "elephant") return Species::elephant;
    return std::nullopt;
}

Text propName(Prop prop) noexcept {
    switch (prop) {
    case Prop::none: return "none";
    case Prop::sword: return "sword";
    case Prop::stone: return "stone";
    case Prop::fish: return "fish";
    case Prop::grass: return "grass";
    case Prop::tree: return "tree";
    }
    return "none";
}

Text token(Text& line) noexcept {
    constexpr Text spaces = " \t\r";
    const auto start = line.find_first_not_of(spaces);
    if (start == Text::npos) {
        line = {};
        return {};
    }
    line.remove_prefix(start);
    const auto result = line.substr(0, line.find_first_of(spaces));
    line.remove_prefix(result.size());
    return result;
}

void respond(Text line, std::uint64_t& latest, std::ostream& output) {
    std::uint64_t revision{};
    if (token(line) != "AF1" || !readNumber(token(line), revision) || revision == 0) {
        output << "AF1 0 ERROR header\n";
        return;
    }
    if (revision <= latest) {
        output << "AF1 " << revision << " ERROR stale\n";
        return;
    }

    std::array<Text, maxArguments> args{};
    std::size_t count{};
    while (count < args.size()) {
        const auto arg = token(line);
        if (arg.empty()) break;
        args[count++] = arg;
    }
    const auto request = parse(std::span(args).first(count));
    if (!request || !token(line).empty()) {
        output << "AF1 " << revision << " ERROR request\n";
        return;
    }

    latest = revision;
    output << "AF1 " << revision << " BEGIN " << request->intervals + 1 << '\n';
    const bool success = writeCsv(output, *request);
    output << "AF1 " << revision << (success ? " END\n" : " ERROR bake\n");
}

} // namespace

std::optional<Request> parse(std::span<const Text> args) noexcept {
    if (args.size() < 2 || args.size() > maxArguments) return std::nullopt;
    const auto subject = species(args[0]);
    if (!subject || (args[1] != "walk" && args[1] != "act")) return std::nullopt;
    Request request;
    auto& controls = request.controls;
    controls.species = *subject;
    controls.acting = args[1] == "act";
    bool timeSet{}, strideSet{}, liftSet{}, actionSet{};
    for (std::size_t i = 2; i < args.size(); ++i) {
        const auto flag = args[i];
        if (flag == "--travel" && !request.travel) {
            request.travel = true;
            continue;
        }
        if (++i == args.size()) return std::nullopt;
        const auto value = args[i];
        if (flag == "--frames" && !timeSet) {
            if (!readNumber(value, request.intervals) || request.intervals == 0 ||
                request.intervals > maxIntervals) return std::nullopt;
            timeSet = true;
        } else if (flag == "--phase" && !timeSet) {
            if (!readNumber(value, controls.phase)) return std::nullopt;
            request.intervals = 0;
            timeSet = true;
        } else if (flag == "--stride" && !strideSet) {
            if (!readNumber(value, controls.stride)) return std::nullopt;
            strideSet = true;
        } else if (flag == "--lift" && !liftSet) {
            if (!readNumber(value, controls.lift)) return std::nullopt;
            liftSet = true;
        } else if (flag == "--action" && !actionSet) {
            if (!readNumber(value, controls.action)) return std::nullopt;
            actionSet = true;
        } else {
            return std::nullopt;
        }
    }
    if (!valid(controls)) return std::nullopt;
    return request;
}

bool writeCsv(std::ostream& output, const Request& request) {
    auto controls = request.controls;
    if (!valid(controls) || request.intervals > maxIntervals || !output) return false;
    output << "frame,seconds,phase,joint,parent,name,x_m,y_m,z_m,radius_m,foot,planted,"
              "prop,axis_x,axis_y,axis_z,length_m\n";

    // One scratch frame, independent of the recipient's locale or precision.
    std::ostringstream rows;
    rows.imbue(std::locale::classic());
    rows << std::setprecision(std::numeric_limits<double>::max_digits10);
    Pose pose;
    for (unsigned i = 0; i <= request.intervals; ++i) {
        if (request.intervals != 0) {
            controls.phase = static_cast<double>(i) / request.intervals;
        }
        if (!sample(controls, pose)) return false;
        const double origin = request.travel ? pose.travel * controls.phase : 0;
        rows.str({});
        for (std::size_t j = 0; j < pose.count; ++j) {
            const auto& joint = pose.joints[j];
            const auto position = joint.position;
            const auto prop = pose.prop.joint == static_cast<int>(j) ? pose.prop : Attachment{};
            rows << i << ',' << pose.duration * controls.phase << ',' << controls.phase << ','
                 << j << ',' << joint.parent << ',' << joint.name << ','
                 << position.x + origin << ',' << position.y << ',' << position.z << ','
                 << joint.radius << ',' << joint.foot << ',' << joint.planted << ','
                 << propName(prop.kind) << ',' << prop.axis.x << ',' << prop.axis.y << ','
                 << prop.axis.z << ',' << prop.length << '\n';
        }
        if (!rows || !(output << rows.view())) return false;
    }
    return true;
}

bool serve(std::istream& input, std::ostream& output) {
    std::uint64_t latest{};
    std::array<char, maxLine + 1> line{};
    while (output) {
        input.getline(line.data(), static_cast<std::streamsize>(line.size()));
        if (input.bad()) return false;
        if (input.fail()) {
            if (input.eof()) return true;
            input.clear();
            input.ignore(std::numeric_limits<std::streamsize>::max(), '\n');
            if (input.bad()) return false;
            output << "AF1 0 ERROR size\n";
        } else {
            // Use the byte count, including any embedded NUL, rather than
            // trusting the first zero to terminate a request.
            const auto size = static_cast<std::size_t>(input.gcount() - (input.eof() ? 0 : 1));
            respond({line.data(), size}, latest, output);
        }
        output.flush();
    }
    return false;
}

} // namespace af::worker
