#include <af/worker.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <initializer_list>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>

namespace {
using namespace af::worker;
using Text = std::string_view;

void check(bool condition, const char* message) {
    if (!condition) throw std::runtime_error(message);
}

std::optional<Request> decode(std::initializer_list<Text> args) {
    return parse({args.begin(), args.size()});
}

void checkParse() {
    const auto job = decode({"dinosaur", "act", "--frames", "600", "--lift", "0.5",
                             "--action", "0.25", "--travel", "--stride", "1.2"});
    check(job && job->intervals == 600 && job->travel && job->controls.acting &&
          job->controls.stride == 1.2 && job->controls.action == .25 && job->controls.lift == .5 &&
          job->controls.species == af::Species::dinosaur, "Valid options lost");
    check(!decode({}) && !decode({"wolf", "act"}) && !decode({"human", "run"}), "Unknown mode");
    for (Text value : {"NaN", "inf", "-0.2", "1.001", "0.2x", "", "1e9999"}) {
        check(!decode({"human", "walk", "--phase", value}), "Invalid phase accepted");
    }
    for (Text value : {"0", "601", "-1", "1.1", "0xff", "184467440737095516160"}) {
        check(!decode({"human", "walk", "--frames", value}), "Invalid count accepted");
    }
    check(!decode({"giraffe", "act", "--lift"}) &&
          !decode({"elephant", "act", "--action", "2"}) &&
          !decode({"cheetah", "walk", "--stride", "1", "--stride", "0.5"}) &&
          !decode({"human", "act", "--frames", "2", "--phase", "1"}) &&
          !decode({"crocodile", "walk", "--travel", "--travel"}), "Ambiguous or incomplete flags");
}

std::string bake(Request job) {
    std::ostringstream csv;
    check(writeCsv(csv, job), "CSV bake failed");
    return csv.str();
}

double rootX(const std::string& csv) {
    constexpr Text label = ",-1,Pelvis,";
    const auto start = csv.find(label);
    check(start != std::string::npos, "Missing root");
    return std::stod(csv.substr(start + label.size()));
}

void checkBake() {
    auto job = decode({"human", "act", "--phase", "1"}).value();
    const auto end = bake(job);
    job.travel = true;
    const auto travelling = bake(job);
    check(std::abs(rootX(travelling) - rootX(end) - 1.06) < 1e-10, "Endpoint root motion lost");
    check(end.find(",Right hand,") != std::string::npos && end.find(",sword,") != std::string::npos &&
          end.find(",1,1,none,") != std::string::npos, "Missing grip or stance flag");
    job.intervals = 3;
    const auto cycle = bake(job);
    check(std::count(cycle.begin(), cycle.end(), '\n') ==
          (std::count(end.begin(), end.end(), '\n') - 1) * 4 + 1, "Cycle endpoint omitted");
    job.intervals = maxIntervals + 1;
    std::ostringstream rejected;
    check(!writeCsv(rejected, job) && rejected.str().empty(), "Invalid bake wrote data");
}

std::string session(const std::string& lines) {
    std::istringstream input(lines);
    std::ostringstream output;
    check(serve(input, output), "Session failed");
    return output.str();
}

void checkProtocol() {
    const std::string commands =
        "AF1 4 elephant act --phase 0.27\r\n"
        "AF1 3 human walk\n"
        "AF1 4 human walk\n"
        "AF1 5 human act --frames 0\n"
        "AF1 6 crocodile act --frames 1";
    const auto reply = session(commands);
    check(reply.starts_with("AF1 4 BEGIN 1\nframe,") && reply.find(",tree,") != std::string::npos &&
          reply.find("AF1 4 END\nAF1 3 ERROR stale\nAF1 4 ERROR stale\n"
                     "AF1 5 ERROR request\nAF1 6 BEGIN 2\n") != std::string::npos &&
          reply.find(",fish,") != std::string::npos && reply.ends_with("AF1 6 END\n"),
          "Revision, payload or response framing error");
    const auto malformed = std::string(maxLine + 1, 'a') + "\nAF2 1 human walk\nAF1 0 human walk\n"
        "AF1 1 human walk" + '\0' + "invalid\nAF1 2 giraffe act --phase 0\n";
    check(session(malformed).starts_with("AF1 0 ERROR size\nAF1 0 ERROR header\nAF1 0 ERROR header\n"
                                        "AF1 1 ERROR request\nAF1 2 BEGIN 1\n"),
          "Malformed input accepted or worker failed to recover");
    std::istringstream broken("AF1 1 human walk\n");
    std::ostringstream output;
    broken.setstate(std::ios::badbit);
    check(!serve(broken, output), "Input error treated as EOF");
    output.setstate(std::ios::badbit);
    check(!writeCsv(output, {}), "Output error ignored");
}
} // namespace

int main() try {
    checkParse();
    checkBake();
    checkProtocol();
    std::cout << "CSV, input limits, worker framing and stale revisions passed\n";
} catch (const std::exception& error) {
    std::cerr << "Worker test failed: " << error.what() << '\n';
    return 1;
}
