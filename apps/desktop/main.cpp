#include "dialogs.hpp"
#include "recording.hpp"

#include <af/glb.hpp>
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <fstream>
#include <sstream>

namespace lab {
namespace fs = std::filesystem;
using Clock = std::chrono::steady_clock;
constexpr wchar_t title[] = L"ActionFigure · Physics Lab";

namespace {

bool prepareExport(std::ostream& output, const Session& session, Action action) {
    const auto* clip = session.clip();
    if (!clip || session.busy()) return false;
    if (action == Action::exportGlb) return af::writeGlb(output, *clip, session.trial.travel);
    if (action == Action::exportCsv) return af::writePhysicsCsv(output, *clip);
    return action == Action::exportJointCsv && session.canExportJoint() &&
           af::writeDriveCsv(output, *clip, session.monitorPoint());
}

class TemporaryFile final {
    std::array<wchar_t, MAX_PATH> path_{};
    bool ownsFile_{};

  public:
    explicit TemporaryFile(const fs::path& folder)
        : ownsFile_(!folder.empty() && GetTempFileNameW(folder.c_str(), L"af", 0, path_.data()) != 0) {}
    TemporaryFile(const TemporaryFile&) = delete;
    TemporaryFile& operator=(const TemporaryFile&) = delete;
    ~TemporaryFile() {
        if (ownsFile_) DeleteFileW(path_.data());
    }
    const wchar_t* path() const noexcept { return ownsFile_ ? path_.data() : nullptr; }
    bool publish(const fs::path& destination) noexcept {
        if (!ownsFile_ ||
            !MoveFileExW(path(), destination.c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH))
            return false;
        ownsFile_ = false;
        return true;
    }
};

// Only a fully written, closed file in the same folder can replace a previous export.
bool saveExport(const fs::path& destination, std::string_view data) {
    if (destination.empty() || data.empty()) return false;
    TemporaryFile temp(destination.parent_path());
    if (!temp.path()) return false;
    std::ofstream file(temp.path(), std::ios::binary);
    file.write(data.data(), static_cast<std::streamsize>(data.size()));
    file.close();
    return file && temp.publish(destination);
}

void exportClip(HWND window, const Session& session, Action action) {
    // Snapshot the approved take before entering the dialog's nested message loop.
    std::ostringstream buffer(std::ios::binary);
    if (!prepareExport(buffer, session, action)) {
        MessageBoxW(window, L"Could not prepare this trial for export.", title, MB_ICONERROR);
        return;
    }
    std::array<wchar_t, MAX_PATH> name{};
    const auto motion =
        std::array{L"walk", L"jump", L"leap"}.at(static_cast<std::size_t>(session.trial.physics.movement));
    const int cycles = session.trial.cycles();
    const bool glb = action == Action::exportGlb;
    const bool joint = action == Action::exportJointCsv;
    const auto extension = glb ? L"glb" : L"csv";
    std::wstring suffix;
    if (glb) suffix = session.trial.travel ? L"-world" : L"-in-place";
    if (joint) {
        const auto point = session.monitorPoint();
        suffix = point == session.reference(0).count ? L"-grip" : std::format(L"-joint-{}", point);
    }
    const auto suggestion = std::format(L"{}-{}-{}{}{}.{}", session.trial.preset().filename, motion,
                                        session.trial.controls.acting ? L"act" : L"plain",
                                        cycles > 1 ? std::format(L"-{}cycles", cycles) : L"", suffix, extension);
    if (suggestion.size() < name.size()) std::copy(suggestion.begin(), suggestion.end(), name.begin());
    OPENFILENAMEW picker{};
    picker.lStructSize = sizeof picker;
    picker.hwndOwner = window;
    picker.lpstrFilter = glb   ? L"glTF animation (*.glb)\0*.glb\0"
                         : joint ? L"Joint drive (*.csv)\0*.csv\0"
                                 : L"Physics trial (*.csv)\0*.csv\0";
    picker.lpstrTitle = glb ? L"Export trial GLB" : joint ? L"Export joint CSV" : L"Export trial CSV";
    picker.lpstrFile = name.data();
    picker.nMaxFile = static_cast<DWORD>(name.size());
    picker.lpstrDefExt = extension;
    picker.Flags = OFN_NOCHANGEDIR | OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST;
    if (!GetSaveFileNameW(&picker)) {
        if (CommDlgExtendedError())
            MessageBoxW(window, L"Could not open the selected path. Try a shorter file name.", title,
                        MB_ICONERROR);
        return;
    }

    if (!saveExport(name.data(), buffer.view()))
        MessageBoxW(window, L"Could not write the export. Check the output folder.", title, MB_ICONERROR);
}

class Window final {
    Dashboard ui_;
    RecordingPlayer recording_;
    Worker worker_;
    std::unique_ptr<gd::Bitmap> buffer_;
    Hit drag_{};
    Point previous_{};
    float scale_{1};
    Clock::time_point last_{Clock::now()};
    bool designing_{};

    void revise(bool fit = false, bool changed = true) {
        if (auto request = ui_.session.revise(fit, changed)) {
            worker_.submit(std::move(*request));
            ui_.fit();
        }
    }

    void reviseProfile(bool fit = false) {
        ui_.session.edits.changed = true;
        revise(fit);
    }

    void setValue(const Hit& hit, double value) {
        auto& s = ui_.session;
        if (hit.poseInput()) {
            if (ui_.page != Page::pose || !s.canEditPose()) return;
            s.playing = false;
            if (hit.action == Action::keyStep)
                s.selectPose(s.keyEdit.joint, static_cast<int>(value));
            else
                parameter(s, hit.action) = value;
            return;
        }
        auto& setting = parameter(s, hit.action);
        if (setting == value) return;
        setting = value;
        if (hit.estimates()) return; // scratch inputs have no effect on the active trial
        if (hit.editsProfile())
            reviseProfile(hit.refits());
        else
            revise();
    }

    void exchangeProject(HWND hwnd, bool save) {
        auto& s = ui_.session;
        if (s.busy() || (save && !s.clip())) return;
        const auto path = documentPath(hwnd, save, s.trial.preset(), Document::project);
        if (!path) return;
        if (save) {
            if (!s.saveProject(*path))
                MessageBoxW(hwnd, L"Could not write this project. Check the folder and file permissions.",
                            title, MB_ICONERROR);
            return;
        }
        if (_wcsicmp(path->stem().extension().c_str(), L".afmotion") == 0) {
            if (!recording_.open(*path)) {
                MessageBoxW(hwnd, L"A recording could not start. Let the previous solve finish and retry.",
                            title, MB_ICONWARNING);
            }
            last_ = Clock::now();
            return;
        }
        af::Project next;
        if (!af::loadProject(*path, next)) {
            MessageBoxW(hwnd, L"Choose a valid Studio .af.json file. Jumps require 1× speed, Earth gravity "
                               "and no pose keys.", title, MB_ICONERROR);
            return;
        }
        if (next.reviewed &&
            MessageBoxW(hwnd, L"This file includes Studio review history. Lab can edit the current physical "
                              "take only. Save to a different file to keep that history. Continue?", title,
                        MB_YESNO | MB_DEFBUTTON2) != IDYES) return;
        if (s.wouldReplaceEdits(next) &&
            MessageBoxW(hwnd, L"Replace unsaved trial settings or shared muscles for the incoming rig?", title,
                        MB_YESNO | MB_DEFBUTTON2) != IDYES) return;
        if (auto request = s.open(std::move(next)))
            worker_.submit(std::move(*request));
        else
            MessageBoxW(hwnd, L"Cannot prepare this project's poses. Previous trial retained.", title,
                        MB_ICONERROR);
    }

    void tick(HWND hwnd) {
        if (recording_.visible() || recording_.loading()) {
            const auto now = Clock::now();
            const bool paused = IsIconic(hwnd) || !IsWindowEnabled(hwnd);
            if (recording_.tick(paused ? 0. : std::chrono::duration<double>(now - last_).count()))
                InvalidateRect(hwnd, nullptr, FALSE);
            if (recording_.visible()) {
                last_ = now;
                return;
            }
        }
        // Leave the playback cursor and any pending worker result intact.
        // Closing Help starts a fresh time interval before the next tick.
        if (ui_.helpOpen()) return;
        auto& s = ui_.session;
        const bool opening = s.opening();
        if (auto result = worker_.collect(); result && s.accept(std::move(*result))) {
            if (opening) {
                if (s.rejected()) {
                    MessageBoxW(hwnd, L"Simulation failed. The previous project is unchanged.", title,
                                MB_ICONWARNING);
                } else {
                    ui_.page = designing_ ? Page::design : Page::trial;
                    ui_.selectedBone = 2;
                    ui_.resetView();
                }
                designing_ = false;
            }
            ui_.fit();
            if (s.rejected() && GetCapture() == hwnd) ReleaseCapture();
            InvalidateRect(hwnd, nullptr, FALSE);
            // Refresh hit targets immediately if the visible rig or panel changed.
            if (opening || s.rejected()) UpdateWindow(hwnd);
        }
        const auto now = Clock::now();
        const double elapsed = std::chrono::duration<double>(now - last_).count();
        last_ = now;
        if (opening || !s.playing || IsIconic(hwnd) || !IsWindowEnabled(hwnd)) return;
        s.advance(elapsed, ui_.loop);
        InvalidateRect(hwnd, nullptr, FALSE);
    }

    void chooseJoint(HWND hwnd, Action id) {
        auto& s = ui_.session;
        const auto& pose = s.reference(0);
        auto& edits = s.edits;
        std::vector<std::wstring> names;
        if (id == Action::via) names.emplace_back(L"No guide");
        if (id == Action::point) names.emplace_back(L"No local change");
        for (std::size_t i = 1; i < pose.count; ++i) names.push_back(wide(pose.joints[i].name));
        if (id == Action::monitor) {
            if (s.trial.controls.acting) names.emplace_back(L"Prop grip");
            const auto previous = s.monitorPoint() ? s.monitorPoint() - 1 : 0;
            if (auto selected = choose(hwnd, names, previous)) s.monitor(*selected + 1);
            return;
        }
        if (id == Action::point) {
            auto& c = edits.condition;
            if (s.trial.controls.acting) names.emplace_back(L"Prop grip");
            if (auto selected = choose(hwnd, names, c.point)) {
                if (*selected)
                    c.point = *selected;
                else
                    c = {.responseMs = c.responseMs};
                revise();
            }
            return;
        }
        if (!edits.profile.rig.count) return;
        auto& m = edits.route();
        auto& site = id == Action::origin ? m.origin : id == Action::insertion ? m.insertion : m.guide;
        const int offset = id == Action::via ? 0 : 1;
        if (auto selected = choose(hwnd, names, std::max(0, site.joint - offset))) {
            const int joint = static_cast<int>(*selected) + offset;
            site = joint ? af::MuscleAnchor{joint, site.joint > 0 ? site.fraction : .5} : af::MuscleAnchor{};
            reviseProfile(true);
        }
    }

    void poseAction(HWND hwnd, Action id) {
        auto& s = ui_.session;
        if (ui_.page != Page::pose || !s.canEditPose()) return;
        s.playing = false;
        auto& edit = s.keyEdit;
        if (id == Action::keyJoint) {
            const auto& rig = s.reference(0);
            std::vector<std::wstring> names;
            for (std::size_t i = 0; i < rig.count; ++i)
                names.push_back((i ? L"" : L"Root · ") + wide(rig.joints[i].name));
            if (auto selected = choose(hwnd, names, edit.joint))
                s.selectPose(static_cast<int>(*selected), s.poseStep());
        } else if (id == Action::selectKey) {
            auto keys = s.trial.keys;
            if (keys.empty()) return;
            std::sort(keys.begin(), keys.end(), [](const af::Key& a, const af::Key& b) {
                return a.step == b.step ? a.joint < b.joint : a.step < b.step;
            });
            std::vector<std::wstring> names;
            for (const auto& key : keys)
                names.push_back(std::format(L"Step {}  ·  {}", key.step,
                                            wide(s.reference(0).joints.at(key.joint).name)));
            const auto index = static_cast<std::size_t>(edit.find(keys, s.poseStep()) - keys.begin());
            if (auto selected = choose(hwnd, names, index)) {
                const auto& key = keys.at(*selected);
                s.selectPose(key.joint, key.step);
            }
        } else if (id == Action::resetKey) {
            edit.degrees = edit.original;
        } else {
            if (id == Action::deleteKey && edit.changed()) return;
            if (auto request = s.editPose(id == Action::deleteKey)) {
                worker_.submit(std::move(*request));
                ui_.fit();
            }
        }
    }

    void selectDesign(HWND hwnd) {
        auto& s = ui_.session;
        if (s.busy() || !s.clip()) return;
        s.playing = false;
        if (s.trial.controls.design) {
            ui_.page = ui_.page == Page::design ? Page::trial : Page::design;
            return;
        }
        std::vector<std::wstring> choices{
            L"Copy " + std::wstring(s.trial.preset().name) + L" with motion and muscles",
            L"Start with torso and legs"
        };
        if (s.hasCustom()) choices.push_back(L"Return to my custom rig");
        const auto selected = choose(hwnd, choices, s.hasCustom() ? 2 : 0);
        if (!selected) return;
        if (*selected == 2) {
            if (auto request = s.switchSlot(customSlot)) {
                worker_.submit(std::move(*request));
                ui_.page = Page::design;
                ui_.resetView();
                ui_.fit();
            }
            return;
        }
        auto p = s.project();
        const auto name = TextPrompt::ask(hwnd, L"Name your rig", L"My " + std::wstring(s.trial.preset().name));
        if (!name) return;
        if (!createRig(p, *name, *selected == 1)) {
            MessageBoxW(hwnd, L"Choose a short rig name without commas or quotes.", title, MB_ICONWARNING);
            return;
        }
        if (s.wouldReplaceEdits(p) &&
            MessageBoxW(hwnd, L"Replace the unsaved custom rig and its motion drafts?", title,
                        MB_YESNO | MB_DEFBUTTON2) != IDYES) return;
        if (auto request = s.open(std::move(p), true)) {
            designing_ = true;
            worker_.submit(std::move(*request));
        } else {
            MessageBoxW(hwnd, L"This design cannot produce the selected motion.", title, MB_ICONWARNING);
        }
    }

    void editDesign(HWND hwnd, Action id, int index) {
        auto& s = ui_.session;
        if (s.busy() || !s.trial.controls.design || ui_.page != Page::design) return;
        s.playing = false;
        const auto species = s.trial.controls.species;
        auto design = *s.trial.controls.design;
        auto& bones = design.bones;
        auto selected = ui_.boneIndex();
        auto& b = bones.at(selected);
        if (id == Action::designPick) {
            if (index >= 0 && static_cast<std::size_t>(index) < bones.size()) ui_.selectedBone = index;
            return;
        }
        if (id == Action::designJoint || id == Action::boneParent || id == Action::grip) {
            std::vector<std::wstring> names;
            std::vector<std::size_t> indices;
            const auto current = id == Action::grip ? static_cast<std::size_t>(design.grip)
                               : id == Action::boneParent ? static_cast<std::size_t>(b.parent) : selected;
            std::size_t checked = 0;
            const auto limit = id == Action::boneParent ? selected : bones.size();
            for (std::size_t i = 0; i < limit; ++i) {
                if (id != Action::designJoint && af::refittedSource(species, bones[i].source)) continue;
                if (i == current) checked = indices.size();
                indices.push_back(i);
                names.push_back(std::format(L"{}  ·  {}", i, wide(bones[i].name)));
            }
            const auto choice = choose(hwnd, names, checked);
            if (!choice || checked == *choice) return;
            const auto joint = indices.at(*choice);
            if (id == Action::designJoint) {
                ui_.selectedBone = joint;
                return;
            }
            if (id == Action::boneParent) b.parent = static_cast<int>(joint);
            else design.grip = static_cast<int>(joint);
        } else if (id == Action::appendBone) {
            const auto name = TextPrompt::ask(hwnd, L"New child of " + wide(b.name),
                                              std::format(L"Bone {}", bones.size()));
            if (!name || bones.size() >= af::max_joints) return;
            bones.push_back({*name, static_cast<int>(selected), -1, {.10, 0, .10}, .02, .1});
            selected = bones.size() - 1;
        } else if (id == Action::trimBone) {
            if (selected + 1 != bones.size() || !s.canTrimDesign()) return;
            selected = static_cast<std::size_t>(b.parent);
            bones.pop_back();
        } else if (id == Action::designName || id == Action::boneName) {
            auto& label = id == Action::designName ? design.name : b.name;
            const auto value = TextPrompt::ask(hwnd, L"Name  ·  up to 48 UTF-8 bytes", wide(label));
            if (!value || *value == label) return;
            label = *value;
        } else {
            const auto adjust = [&](double& value, double lo, double hi, double units = 1) {
                const auto result = numberInput(hwnd, Hit{id, {}, 0, lo, hi, 0, units}, value);
                if (!result || value == *result) return false;
                value = *result;
                return true;
            };
            switch (id) {
            case Action::designSize: if (!adjust(design.size, .5, 2)) return; break;
            case Action::boneMass: if (!adjust(b.mass, .001, 10000)) return; break;
            case Action::boneRadius: if (!adjust(b.radius, .001, 2, 1000)) return; break;
            case Action::boneLength: if (!adjust(b.scale, .25, 4)) return; break;
            case Action::boneOffset:
                if (!adjust(index == 0 ? b.offset.x : index == 1 ? b.offset.y : b.offset.z, -5, 5)) return;
                break;
            default: return;
            }
        }
        if (!af::validRig(species, design)) {
            MessageBoxW(hwnd, L"Use unique names up to 48 UTF-8 bytes and a branch length of 0.005 to 5 m.",
                        title, MB_ICONWARNING);
        } else if (auto request = s.editDesign(std::move(design))) {
            ui_.selectedBone = selected;
            worker_.submit(std::move(*request));
            ui_.fit();
        } else {
            MessageBoxW(hwnd, L"Check bone references, muscle attachments and reach. Previous rig retained.",
                        title, MB_ICONWARNING);
        }
    }

    void edit(HWND hwnd, Action id, int index) {
        if (id >= Action::designName && id <= Action::grip) return editDesign(hwnd, id, index);
        auto& s = ui_.session;
        auto& edits = s.edits;
        auto& profile = edits.profile;
        if ((id == Action::openProfile || id == Action::presets) && edits.changed &&
            MessageBoxW(hwnd, L"Discard unsaved muscle changes for this rig?", title,
                        MB_YESNO | MB_DEFBUTTON2) != IDYES)
            return;
        switch (id) {
        case Action::page: {
            const auto next = static_cast<Page>(index);
            if (next == Page::pose && !s.walking()) return;
            if (next == Page::pose || ui_.page == Page::pose) s.seek(s.frame);
            ui_.page = next;
            break;
        }
        case Action::selectKey:
        case Action::keyJoint:
        case Action::resetKey:
        case Action::applyKey:
        case Action::deleteKey:
            poseAction(hwnd, id);
            break;
        case Action::openProfile:
            if (auto path = documentPath(hwnd, false, s.trial.preset(), Document::profile)) {
                if (!af::loadProfile(*path, s.trial.controls.species, profile, s.trial.controls.design)) {
                    MessageBoxW(hwnd, L"Check that the profile contains muscles for the selected rig.", title,
                                MB_ICONERROR);
                    return;
                }
                edits.selected = 0;
                edits.changed = false;
                ui_.page = Page::routes;
                revise();
                s.estimate.reset(edits, s.trial.controls.design);
            }
            break;
        case Action::saveProfile:
            if (auto path = documentPath(hwnd, true, s.trial.preset(), Document::profile)) {
                if (af::saveProfile(*path, profile, s.trial.controls.design))
                    s.markSaved();
                else
                    MessageBoxW(hwnd, L"Could not write this muscle profile.", title, MB_ICONERROR);
            }
            break;
        case Action::presets:
            if (edits.presetsFor(s.trial.controls.species, index == 1, s.trial.controls.design)) {
                revise();
                s.estimate.reset(edits, s.trial.controls.design);
            } else {
                MessageBoxW(hwnd, L"Could not prepare these muscle routes.", title, MB_ICONERROR);
            }
            break;
        case Action::resetEstimate:
            s.estimate.reset(edits, s.trial.controls.design);
            break;
        case Action::applyEstimate:
            if (s.estimate.apply(edits)) revise();
            break;
        case Action::route: {
            std::vector<std::wstring> names;
            for (std::size_t i = 0; i < profile.rig.count; ++i)
                names.push_back(std::format(L"{}  ·  {}", i + 1, wide(profile.names[i])));
            if (auto selected = choose(hwnd, names, edits.selected)) s.select(*selected);
            break;
        }
        case Action::rename: {
            auto& name = profile.names.at(edits.selected);
            if (auto value = TextPrompt::ask(hwnd, L"Muscle name", wide(name))) {
                if (value->empty() || std::any_of(value->begin(), value->end(),
                                                  [](unsigned char c) { return c < 32 || c == 127; })) {
                    MessageBoxW(hwnd, L"Enter a name using up to 64 printable characters.", title,
                                MB_ICONWARNING);
                    return;
                }
                name = *value;
                reviseProfile();
            }
            break;
        }
        case Action::add:
            if (edits.add(s.trial.controls.design)) reviseProfile();
            break;
        case Action::remove:
            edits.remove();
            reviseProfile();
            break;
        case Action::clear:
            if (MessageBoxW(hwnd, L"Remove all routes for this rig?", title, MB_YESNO | MB_DEFBUTTON2) ==
                IDYES) {
                edits.clear();
                reviseProfile();
            }
            break;
        case Action::fitRest:
            reviseProfile(true);
            break;
        case Action::origin:
        case Action::via:
        case Action::insertion:
        case Action::point:
        case Action::monitor:
            chooseJoint(hwnd, id);
            break;
        case Action::channel: {
            std::vector<std::wstring> names{L"All six channels"};
            names.insert(names.end(), channelNames.begin(), channelNames.end());
            auto& channel = edits.condition.channel;
            if (auto selected = choose(hwnd, names, channel + 1)) {
                channel = static_cast<int>(*selected) - 1;
                revise();
            }
            break;
        }
        case Action::resetDrive:
            edits.condition = {};
            s.trial.tensionScale = 1;
            revise();
            break;
        default:
            break;
        }
    }

    void activate(HWND hwnd, Action id, int index = 0) {
        auto& s = ui_.session;
        auto& t = s.trial;
        switch (id) {
        case Action::help:
            ui_.toggleHelp();
            last_ = Clock::now();
            break;
        case Action::design:
            selectDesign(hwnd);
            break;
        case Action::captureA:
            if (s.busy() || !s.clip() || s.authored) return;
            if (!ui_.comparison.capture(s.clip()))
                MessageBoxW(hwnd, L"Could not capture this trial. The prior comparison is unchanged.",
                            title, MB_ICONWARNING);
            ui_.fit();
            break;
        case Action::ghostA:
            ui_.comparison.visible = !ui_.comparison.visible;
            ui_.fit();
            break;
        case Action::clearA:
            ui_.comparison.clear();
            ui_.fit();
            break;
        case Action::helpTopic:
            ui_.selectTopic(index);
            break;
        case Action::openProject:
        case Action::saveProject:
            exchangeProject(hwnd, id == Action::saveProject);
            break;
        case Action::travel:
            s.toggleTravel();
            ui_.fit();
            break;
        case Action::rig:
        case Action::movement: {
            auto request = id == Action::rig
                               ? s.switchTrial(static_cast<af::Species>(index))
                               : s.switchSlot(t.index(), static_cast<af::Movement>(index));
            if (request) {
                worker_.submit(std::move(*request));
                if (!s.walking() && ui_.page == Page::pose) ui_.page = Page::trial;
                if (!t.controls.design && ui_.page == Page::design) ui_.page = Page::trial;
                if (id == Action::rig) ui_.resetView();
                ui_.fit();
            }
            break;
        }
        case Action::prop:
            t.controls.acting = !t.controls.acting;
            revise();
            break;
        case Action::cycles:
            if (t.canRepeat() && t.walkCycles != index) {
                t.walkCycles = index;
                revise();
            }
            break;
        case Action::assisted:
        case Action::dynamic:
        case Action::muscles: {
            s.authored = false;
            const bool enabled = id == Action::assisted;
            const bool muscles = id == Action::muscles;
            if (enabled != t.physics.assisted || muscles != t.physics.muscleOnly) {
                t.physics.muscleOnly = muscles;
                t.physics.assisted = enabled;
                revise();
            }
            break;
        }
        case Action::target:
            s.authored = true;
            break;
        case Action::guide:
            s.ghost = !s.ghost;
            break;
        case Action::forces:
            s.forces = !s.forces;
            break;
        case Action::fit:
            ui_.resetView();
            break;
        case Action::reset: {
            if (!t.keys.empty() &&
                MessageBoxW(hwnd, L"Reset the trial and clear its pose keys?", title,
                            MB_YESNO | MB_DEFBUTTON2) != IDYES) return;
            const auto species = t.controls.species;
            const auto design = t.controls.design;
            const auto motion = t.physics.movement;
            t = {};
            t.controls.species = species;
            t.controls.design = design;
            t.physics.movement = motion;
            s.edits.condition = {};
            s.authored = false;
            ui_.resetView();
            revise();
            s.seek(6);
            break;
        }
        case Action::exportGlb:
        case Action::exportCsv:
        case Action::exportJointCsv:
            if (s.busy() || !s.clip()) return;
            s.playing = false;
            exportClip(hwnd, s, id);
            break;
        case Action::firstLimit:
            s.seekFirstLimit();
            break;
        case Action::loop:
            ui_.loop = !ui_.loop;
            break;
        case Action::previous:
            s.seek(s.frame - 1);
            break;
        case Action::next:
            s.seek(s.frame + 1);
            break;
        case Action::rewind:
            s.seek(0);
            break;
        case Action::play:
            if (!s.playing) last_ = Clock::now();
            s.togglePlayback();
            break;
        default:
            edit(hwnd, id, index);
            break;
        }
        InvalidateRect(hwnd, nullptr, FALSE);
    }

    void move(HWND hwnd, Point p) {
        const Hit current = ui_.hit(p);
        const bool hand = current.action != Action::none && current.action != Action::orbit;
        SetCursor(LoadCursorW(nullptr, hand ? IDC_HAND : IDC_ARROW));
        if (drag_.action != Action::none) {
            if (drag_.action == Action::orbit) {
                ui_.orbit.yaw -= .009 * (p.X - previous_.X);
                ui_.orbit.pitch = std::clamp(ui_.orbit.pitch + .008 * (p.Y - previous_.Y), .04, 1.55);
            } else {
                const double u = std::clamp((p.X - drag_.area.X) / drag_.area.Width, 0.f, 1.f);
                if (drag_.action == Action::scrub) {
                    ui_.session.scrub(u);
                } else if (drag_.slider()) {
                    setValue(drag_, drag_.valueAt(u));
                }
            }
            previous_ = p;
            InvalidateRect(hwnd, nullptr, FALSE);
        }
        if (current.action != ui_.hover.action || current.index != ui_.hover.index ||
            current.number != ui_.hover.number) {
            ui_.hover = current;
            InvalidateRect(hwnd, nullptr, FALSE);
        }
    }

    void repaint(HWND hwnd) {
        struct PaintCycle {
            HWND window;
            PAINTSTRUCT ps{};
            HDC dc{BeginPaint(window, &ps)};
            ~PaintCycle() { EndPaint(window, &ps); }
        } paint{hwnd};
        RECT r{};
        GetClientRect(hwnd, &r);
        if (!paint.dc || r.right < 1 || r.bottom < 1) return;
        const auto width = static_cast<UINT>(r.right), height = static_cast<UINT>(r.bottom);
        if (!buffer_ || buffer_->GetWidth() != width || buffer_->GetHeight() != height) {
            buffer_ = std::make_unique<gd::Bitmap>(r.right, r.bottom, PixelFormat32bppPARGB);
            if (buffer_->GetLastStatus() != gd::Ok) throw std::bad_alloc();
        }
        scale_ = std::min({GetDpiForWindow(hwnd) / 96.f, width / 1080.f, height / 760.f});
        {
            gd::Graphics surface(buffer_.get());
            Paint g(surface, scale_);
            if (recording_.visible()) recording_.paint(g, width / scale_, height / scale_);
            else ui_.paint(g, width / scale_, height / scale_);
        }
        gd::Graphics display(paint.dc);
        display.SetPageUnit(gd::UnitPixel);
        display.DrawImage(buffer_.get(), 0, 0, static_cast<int>(width), static_cast<int>(height));
    }

    LRESULT event(HWND hwnd, UINT msg, WPARAM key, LPARAM data) {
        const auto mouse = [&] { return Point{GET_X_LPARAM(data) / scale_, GET_Y_LPARAM(data) / scale_}; };
        switch (msg) {
        case WM_CREATE:
            revise(false, false);
            return SetTimer(hwnd, 1, 16, nullptr) ? 0 : -1;
        case WM_CLOSE:
            if (ui_.session.unsavedProjects() &&
                MessageBoxW(hwnd, L"Close and discard unsaved trial or muscle changes across all rigs?", title,
                            MB_YESNO | MB_DEFBUTTON2) != IDYES)
                return 0;
            break;
        case WM_DESTROY:
            KillTimer(hwnd, 1);
            PostQuitMessage(0);
            return 0;
        case WM_NCDESTROY:
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            break;
        case WM_GETMINMAXINFO: {
            auto& limits = *reinterpret_cast<MINMAXINFO*>(data);
            limits.ptMinTrackSize = {860, 640};
            return 0;
        }
        case WM_DPICHANGED: {
            auto& r = *reinterpret_cast<RECT*>(data);
            SetWindowPos(hwnd, nullptr, r.left, r.top, r.right - r.left, r.bottom - r.top,
                         SWP_NOZORDER | SWP_NOACTIVATE);
            return 0;
        }
        case WM_SIZE:
            InvalidateRect(hwnd, nullptr, FALSE);
            return 0;
        case WM_ERASEBKGND:
            return 1;
        case WM_PAINT:
            repaint(hwnd);
            return 0;
        case WM_TIMER:
            tick(hwnd);
            return 0;
        case WM_LBUTTONDOWN: {
            if (recording_.visible()) {
                if (recording_.press(mouse())) SetCapture(hwnd);
                last_ = Clock::now();
                InvalidateRect(hwnd, nullptr, FALSE);
                return 0;
            }
            if (ui_.session.opening()) return 0;
            const auto p = mouse();
            const auto hit = ui_.hit(p);
            if (hit.poseInput()) ui_.session.playing = false;
            if (hit.number) {
                if (auto next = numberInput(hwnd, hit, readParameter(ui_.session, hit.action))) {
                    setValue(hit, *next);
                    InvalidateRect(hwnd, nullptr, FALSE);
                }
            } else if (hit.slider() || hit.action == Action::orbit || hit.action == Action::scrub) {
                drag_ = hit;
                previous_ = p;
                SetCapture(hwnd);
                move(hwnd, p);
            } else
                activate(hwnd, hit.action, hit.index);
            return 0;
        }
        case WM_MOUSEMOVE:
            if (recording_.visible()) {
                if (recording_.move(mouse())) InvalidateRect(hwnd, nullptr, FALSE);
            } else move(hwnd, mouse());
            return 0;
        case WM_CAPTURECHANGED:
            recording_.release();
            drag_ = {};
            return 0;
        case WM_LBUTTONUP:
            if (GetCapture() == hwnd) {
                if (recording_.visible()) {
                    recording_.move(mouse());
                    InvalidateRect(hwnd, nullptr, FALSE);
                } else move(hwnd, mouse());
                ReleaseCapture();
            }
            return 0;
        case WM_MOUSEWHEEL:
            if (recording_.visible())
                recording_.wheel(GET_WHEEL_DELTA_WPARAM(key));
            else if (ui_.helpOpen())
                ui_.scrollHelp(GET_WHEEL_DELTA_WPARAM(key));
            else
                ui_.orbit.zoom =
                    std::clamp(ui_.orbit.zoom * std::pow(1.12, GET_WHEEL_DELTA_WPARAM(key) / 120.), .25, 5.);
            InvalidateRect(hwnd, nullptr, FALSE);
            return 0;
        case WM_KEYDOWN:
            if (recording_.visible()) {
                if (key == VK_ESCAPE && GetCapture() == hwnd) ReleaseCapture();
                recording_.key(key, (data & (LPARAM{1} << 30)) != 0);
                last_ = Clock::now();
                InvalidateRect(hwnd, nullptr, FALSE);
                return 0;
            }
            if (drag_.action != Action::none || ui_.session.opening()) return 0;
            if (ui_.helpKey(key, (data & (LPARAM{1} << 30)) != 0)) {
                last_ = Clock::now();
                InvalidateRect(hwnd, nullptr, FALSE);
                return 0;
            }
            if (GetKeyState(VK_CONTROL) & 0x8000) {
                if ((data & (LPARAM{1} << 30)) == 0) {
                    if (key == 'O') activate(hwnd, Action::openProject);
                    if (key == 'S') activate(hwnd, Action::saveProject);
                    if (key == 'E') activate(hwnd, Action::exportGlb);
                }
                return 0;
            }
            if (key == VK_LEFT)
                activate(hwnd, Action::previous);
            else if (key == VK_RIGHT)
                activate(hwnd, Action::next);
            else if ((data & (LPARAM{1} << 30)) == 0) {
                if (key == VK_SPACE) activate(hwnd, Action::play);
                if (key == VK_HOME) activate(hwnd, Action::rewind);
                if (key == 'P') activate(hwnd, Action::prop);
                if (key == 'R') activate(hwnd, Action::travel);
                if (key == 'F') activate(hwnd, Action::fit);
                if (key == 'G') activate(hwnd, Action::guide);
                if (key == 'M')
                    activate(hwnd, Action::page,
                             static_cast<int>(ui_.musclePage() ? Page::trial : Page::routes));
                if (key == 'K')
                    activate(hwnd, Action::page,
                             static_cast<int>(ui_.page == Page::pose ? Page::trial : Page::pose));
                if (ui_.page == Page::pose) {
                    if (key == VK_RETURN) activate(hwnd, Action::applyKey);
                    if (key == VK_ESCAPE) activate(hwnd, Action::resetKey);
                    if (key == VK_DELETE) activate(hwnd, Action::deleteKey);
                }
                if (key >= '1' && key <= '6') activate(hwnd, Action::rig, static_cast<int>(key - '1'));
            }
            return 0;
        }
        return DefWindowProcW(hwnd, msg, key, data);
    }

  public:
    static LRESULT CALLBACK dispatch(HWND hwnd, UINT msg, WPARAM w, LPARAM l) noexcept {
        // Borrow the object from the message loop for this window's lifetime.
        if (msg == WM_NCCREATE) {
            auto* init = reinterpret_cast<CREATESTRUCTW*>(l);
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, reinterpret_cast<LONG_PTR>(init->lpCreateParams));
        }
        auto* self = reinterpret_cast<Window*>(GetWindowLongPtrW(hwnd, GWLP_USERDATA));
        try {
            if (self) return self->event(hwnd, msg, w, l);
            return DefWindowProcW(hwnd, msg, w, l);
        } catch (...) {
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            PostQuitMessage(2);
            return msg == WM_CREATE ? -1 : 0;
        }
    }
};

int runWindow(HINSTANCE instance, int show) {
    SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    WNDCLASSW cls{};
    cls.hInstance = instance;
    cls.lpfnWndProc = Window::dispatch;
    cls.lpszClassName = L"ActionFigureLab";
    cls.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    if (!RegisterClassW(&cls)) return 1;
    Window state;
    RECT area{};
    SystemParametersInfoW(SPI_GETWORKAREA, 0, &area, 0);
    const int width = std::min<int>(area.right - area.left, MulDiv(1380, GetDpiForSystem(), 96));
    const int height = std::min<int>(area.bottom - area.top, MulDiv(892, GetDpiForSystem(), 96));
    const auto hwnd = CreateWindowExW(
        0, cls.lpszClassName, title, WS_OVERLAPPEDWINDOW, area.left + (area.right - area.left - width) / 2,
        area.top + (area.bottom - area.top - height) / 2, width, height, nullptr, nullptr, instance, &state);
    if (!hwnd) return 1;
    ShowWindow(hwnd, show);
    MSG msg{};
    int status;
    while ((status = GetMessageW(&msg, nullptr, 0, 0)) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    if (IsWindow(hwnd)) DestroyWindow(hwnd);
    return status < 0 ? 1 : static_cast<int>(msg.wParam);
}

// Keep a read handle open without FILE_SHARE_DELETE. A failed replacement
// must leave the prior bytes intact, including after we relinquish the lock.
bool checkExportReplacement(const fs::path& folder, std::string_view data) {
    if (folder.empty()) return true;
    TemporaryFile prior(folder);
    if (!prior.path() || !saveExport(prior.path(), "original")) return false;
    {
        const auto handle = CreateFileW(prior.path(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
                                        FILE_ATTRIBUTE_NORMAL, nullptr);
        if (handle == INVALID_HANDLE_VALUE) return false;
        std::unique_ptr<void, decltype(&CloseHandle)> lock(handle, CloseHandle);
        if (saveExport(prior.path(), data)) return false;
    }
    std::ifstream input(prior.path(), std::ios::binary);
    std::string text;
    return std::getline(input, text) && text == "original" && input.eof();
}

// Exercise coalescing, stale-result rejection, shutdown and CSV preparation
// offscreen. Keep the final load distinct from every earlier submission.
bool checkWorker() {
    Session s;
    Worker jobs;
    for (int i = 0; i < 8; ++i) {
        s.trial.controls.acting = i == 7;
        s.trial.kick = .005 * i;
        const auto request = s.revise();
        if (!request || s.clip()) return false;
        jobs.submit(*request);
    }
    const auto deadline = Clock::now() + std::chrono::seconds(30);
    while (Clock::now() < deadline) {
        if (auto result = jobs.collect()) {
            if (!s.accept(std::move(*result)) || !s.clip() || s.clip()->propMass <= 0) return false;
            std::ostringstream csv;
            return !prepareExport(csv, s, Action::exportJointCsv) && csv.view().empty() &&
                   prepareExport(csv, s, Action::exportCsv) && !csv.view().empty();
        }
        std::this_thread::sleep_for(std::chrono::milliseconds(2));
    }
    return false;
}

std::string projectText(const af::Project& project) {
    std::ostringstream json;
    if (!af::writeProject(json, project)) return {};
    return std::move(json).str();
}

bool checkRecordings(const fs::path& folder, gd::Bitmap& buffer, const CLSID& png) {
    using namespace recording_detail;
    if (clockText(59.9999) != L"00:01:00.000" || clockText(3600.125) != L"01:00:00.125" ||
        clockText(86400) != L"24:00:00.000") return false;
    // Exercise every possible seek across the longest time axis without
    // allocating a day of simulated poses in the desktop smoke suite.
    const auto end = af::max_recording_samples - 1;
    std::vector<double> times(end + 1);
    for (std::size_t i = 0; i <= end; ++i)
        times[i] = af::max_recording_seconds * (static_cast<double>(i) / end);
    // Replace several uniformly spaced observations with a dense set
    // of launch, apex and landing samples at hour twelve.
    const auto noon = end / 2;
    for (std::size_t i = noon - 6; i <= noon + 6; ++i)
        times[i] = 43200. + (static_cast<double>(i) - noon) / 60;
    for (std::size_t i = 0; i <= end; ++i) {
        if (frameIndex(times, times[i]) != i || nearestFrame(times, times[i]) != i) return false;
        if (i == 0) continue;
        const double middle = std::midpoint(times[i - 1], times[i]);
        if (frameIndex(times, middle) != i - 1 ||
            nearestFrame(times, std::nextafter(middle, times[i])) != i ||
            nearestFrame(times, std::nextafter(middle, 0.)) != i - 1) return false;
    }
    constexpr std::array tie{0., .5, 2.};
    if (nearestFrame(tie, 1.25) != 1 ||
        nearestFrame(times, -10) != 0 || nearestFrame(times, times.back() + 10) != end ||
        frameIndex(times, times.back() + 10) != end) return false;
    TemporaryFile file(folder.empty() ? fs::temp_directory_path() : folder);
    if (!file.path()) return false;
    RecordingPlayer player;
    const auto wait = [&] {
        const auto deadline = Clock::now() + std::chrono::seconds(30);
        while (player.loading() && Clock::now() < deadline) {
            player.tick(0);
            std::this_thread::sleep_for(std::chrono::milliseconds(1));
        }
        return !player.loading();
    };
    const auto draw = [&] {
        gd::Graphics surface(&buffer);
        Paint g(surface, 1);
        player.paint(g, 1280, 800);
        return surface.GetLastStatus() == gd::Ok;
    };
    // Closing a pending solve must not transfer its eventual result into
    // the next view. A malformed file must remain closable as well.
    if (!player.open(file.path()) || player.open(file.path())) return false;
    player.key(VK_ESCAPE, false);
    if (!wait() || player.visible() || player.ready() || !player.open(file.path()) ||
        !wait() || !player.visible() || player.ready() || !draw()) return false;
    player.key(VK_ESCAPE, false);
    for (std::size_t i = 0; i < presets.size(); ++i) {
        for (bool loaded : {false, true}) {
            af::Project project;
            project.controls.species = project.profile.rig.species = static_cast<af::Species>(i);
            project.controls.acting = loaded;
            project.travel = false;
            project.physics = {.assisted = false, .movement = af::Movement::jump, .muscleOnly = true};
            af::Pose basePose;
            if (!af::sample(project.controls, basePose)) return false;
            std::size_t head = 0;
            while (head < basePose.count && basePose.joints[head].name != "Head") ++head;
            if (head == basePose.count) return false;
            const auto json = std::string(R"({"format":"ActionFigure motion","version":1,"take":)") +
                projectText(project) + R"(,"track":{"seconds":3,"joints":[)" + std::to_string(head) +
                R"(],"rotations":[0,0,0,1,0,0.1,0,0.99498743710662],"jumps":[{"apex":1.5,"lift":1}]}})";
            if (!i && !loaded) {
                auto longJson = json;
                longJson.replace(longJson.find(R"("seconds":3)"), 11, R"("seconds":132)");
                if (!saveExport(file.path(), longJson) || !player.open(file.path()) || !draw()) return false;
                const auto deadline = Clock::now() + std::chrono::seconds(20);
                while (player.loading() && !player.progress() && Clock::now() < deadline) {
                    player.tick(0);
                    std::this_thread::sleep_for(std::chrono::milliseconds(2));
                }
                if (!player.progress() || !draw()) return false;
                player.key(VK_ESCAPE, false);
                if (!wait() || player.ready() || player.visible()) return false;
                if (!player.open(file.path()) || !wait() || !player.ready()) return false;
                player.key('L', false);
                const auto ten = player.index();
                if (!ten || player.playing()) return false;
                player.key(VK_PRIOR, false);
                if (!player.index() || player.index() >= ten) return false;
                player.key('J', false);
                if (player.index()) return false;
                player.key(VK_NEXT, false);
                if (!player.index() || player.index() >= ten) return false;
                player.key(VK_END, false);
                if (player.index() < 10 * ten || !draw()) return false;
                player.key(VK_ESCAPE, false);
            }
            if (!saveExport(file.path(), json) || !player.open(file.path()) || !wait() ||
                !player.ready() || !player.playing() || !draw()) return false;
            player.tick(.99 / 60);
            if (player.index() != 0) return false;
            player.tick(10);
            if (player.playing() || player.index() != 180 || player.tick(1)) return false;
            player.key(VK_SPACE, false);
            if (!player.playing() || player.index() != 0 || !player.press({576, 704}) ||
                player.index() != 90 || player.playing()) return false;
            player.release();
            if (!draw()) return false;
            if (!i && loaded && !folder.empty()) {
                fs::create_directories(folder / "editor");
                if (buffer.Save((folder / "editor/recording.png").c_str(), &png, nullptr) != gd::Ok)
                    return false;
            }
            player.key(VK_RIGHT, false);
            player.key('G', false);
            if (player.index() != 91 || !player.press({520, 300}) || !player.move({580, 320}))
                return false;
            player.release();
            player.wheel(120);
            if (!draw() || player.press({42, 32}) || player.visible() || player.ready()) return false;
        }
    }
    return true;
}

// The core GLB tests reconstruct every joint. Here check that the UI routes
// the accepted take and its selected travel mode to that same encoder.
bool checkGlb(const Session& session, bool travel) {
    std::ostringstream expected(std::ios::binary), actual(std::ios::binary);
    return session.clip() && af::writeGlb(expected, *session.clip(), travel) &&
           prepareExport(actual, session, Action::exportGlb) && actual.view().starts_with("glTF") &&
           actual.view() == expected.view();
}

bool checkProjects(const fs::path& folder, const CLSID& png) {
    Dashboard ui;
    auto& s = ui.session;
    TemporaryFile file(folder);
    const auto run = [&](const std::optional<Request>& request) {
        return request && s.accept(runTrial(*request)) && !s.rejected() && s.clip();
    };
    if (!run(s.revise()) || (!folder.empty() && !file.path())) return false;
    for (std::size_t i = 0; i < presets.size(); ++i) {
        af::Project p;
        p.controls.species = static_cast<af::Species>(i);
        p.physics.assisted = false;
        p.physics.muscleOnly = true;
        p.physics.condition = {5, 2, .95, 2};
        p.physics.capacity = 1.05;
        p.physics.strength = 1.01;
        p.kick = .005;
        if (!af::presetProfile(p.controls.species, p.profile, true)) return false;
        for (auto motion : {af::Movement::walk, af::Movement::jump, af::Movement::leap}) {
            p.physics.movement = motion;
            for (bool prop : {false, true}) {
                p.controls.acting = prop;
                p.travel = !prop;
                const auto expected = projectText(p);
                af::Project incoming = p;
                if (!folder.empty() && (!af::saveProject(file.path(), p) ||
                                        !af::loadProject(file.path(), incoming))) return false;
                const auto before = s.clip();
                const auto request = s.open(std::move(incoming));
                std::ostringstream pending;
                if (!request || !s.opening() || before != s.clip() || s.revise() ||
                    s.accept({request->revision - 1, nullptr}) || !s.opening() ||
                    prepareExport(pending, s, Action::exportGlb) || !pending.view().empty() ||
                    (!folder.empty() && s.saveProject(file.path())) || !run(request) ||
                    s.opening() || s.frame || s.playing || expected.empty() || !checkGlb(s, p.travel) ||
                    projectText(s.project()) != expected || s.clip()->species != p.controls.species ||
                    s.clip()->movement != motion || (s.clip()->propMass > 0) != prop ||
                    std::abs(s.trialOffset(s.lastFrame()) - (prop ? s.travel() : 0)) > 1e-12 ||
                    std::abs(s.targetOffset(s.lastFrame()) - (prop ? 0 : -s.travel())) > 1e-12) return false;
                if (!folder.empty() && (!s.saveProject(file.path()) ||
                                        !af::loadProject(file.path(), incoming) ||
                                        projectText(incoming) != expected)) return false;
            }
        }
    }

    // A timed, keyed sword walk must survive a jump, a rig change and
    // a return to this slot. Each loaded setting remains independent.
    af::Project keyed;
    keyed.controls.acting = true;
    keyed.keys = {{20, 40, {0, 2, 0}}, {20, 90, {0, -3, 0}}};
    keyed.speed = .75;
    keyed.physics.assisted = false;
    keyed.physics.muscleOnly = true;
    keyed.physics.gravity = 9.75;
    keyed.physics.condition = {24, -1, .97, 2};
    keyed.cycles = 3;
    keyed.travel = true;
    if (!af::presetProfile(af::Species::human, keyed.profile, true) || !run(s.open(keyed))) return false;
    const auto expected = projectText(keyed);
    const auto endpoint = s.clip()->frames.back().com;
    af::Take target;
    af::Pose pose;
    if (!target.replace(keyed.controls, keyed.keys) || !target.evaluate(40. / af::steps, pose) ||
        af::length(pose.joints[20].position - s.reference(40).joints[20].position) > 1e-12 ||
        std::abs(s.duration() - pose.duration * 3 / .75) > 1e-12) return false;
    if (!run(s.switchTrial(af::Species::human, af::Movement::jump)) || !s.trial.keys.empty() ||
        s.trial.speed != 1 || s.trial.physics.gravity != 9.81 || !run(s.switchTrial(af::Species::giraffe)) ||
        !run(s.switchTrial(af::Species::human)) || !run(s.switchTrial(af::Species::human, af::Movement::walk)) ||
        projectText(s.project()) != expected || af::length(s.clip()->frames.back().com - endpoint) != 0)
        return false;
    s.seek(260);
    // Exercise the larger header and world-space viewport with repeated keys.
    ui.fit();
    gd::Bitmap bitmap(1440, 900, PixelFormat32bppPARGB);
    {
        gd::Graphics surface(&bitmap);
        Paint paint(surface, 1);
        ui.paint(paint, 1440, 900);
        if (surface.GetLastStatus() != gd::Ok || ui.hit({710, 27}).action != Action::openProject ||
            ui.hit({855, 27}).action != Action::saveProject ||
            ui.hit({1220, 27}).action != Action::exportGlb ||
            ui.hit({1350, 27}).action != Action::exportCsv ||
            ui.hit({1330, 84}).action != Action::travel) return false;
    }
    std::ostringstream world(std::ios::binary), stationary(std::ios::binary);
    if (!checkGlb(s, true) || !prepareExport(world, s, Action::exportGlb)) return false;
    if (!folder.empty()) {
        fs::create_directories(folder / "editor");
        const auto path = folder / "editor/project.glb";
        if (bitmap.Save((folder / "editor/project.png").c_str(), &png, nullptr) != gd::Ok ||
            !checkExportReplacement(folder, world.view()) || !saveExport(path, world.view())) return false;
        std::ifstream saved(path, std::ios::binary);
        std::string bytes(world.view().size(), '\0');
        if (!saved.read(bytes.data(), static_cast<std::streamsize>(bytes.size())) ||
            bytes != world.view() || saved.peek() != std::char_traits<char>::eof()) return false;
    }
    const auto* prior = s.clip();
    s.toggleTravel();
    if (!s.wouldReplaceEdits(keyed) || !s.unsavedProjects() || s.clip() != prior ||
        !checkGlb(s, false) || !prepareExport(stationary, s, Action::exportGlb) ||
        stationary.view() == world.view()) return false;
    const auto accepted = projectText(s.project());
    auto invalid = keyed;
    invalid.keys[0].joint = -1;
    if (s.open(invalid) || s.clip() != prior || s.opening()) return false;
    if (!folder.empty()) {
        af::Project ignored;
        if (!saveExport(file.path(), "{") || af::loadProject(file.path(), ignored)) return false;
    }
    // Explicitly overriding the knee is a legal pose but breaks ground
    // contact. Rejecting the solve must restore the accepted walk.
    invalid.keys = {{4, 0, {0, 1, 0}}};
    const auto bad = s.open(invalid);
    if (!bad || !s.accept(runTrial(*bad)) || !s.rejected() || s.clip() != prior ||
        s.frame != 260 || projectText(s.project()) != accepted) return false;
    s.trial.kick = .03;
    const auto stale = s.revise();
    s.trial.keys = invalid.keys;
    const auto latest = s.revise();
    if (!stale || !latest || s.accept({stale->revision, nullptr}) || !s.accept(runTrial(*latest)) ||
        !s.rejected() || s.clip() != prior || s.frame != 260 || projectText(s.project()) != accepted)
        return false;
    std::ostringstream restored(std::ios::binary);
    if (!prepareExport(restored, s, Action::exportGlb) || restored.view() != stationary.view()) return false;
    if (!folder.empty() && (!s.saveProject(file.path()) || s.wouldReplaceEdits(keyed))) return false;
    return true;
}

bool checkPoseEditor(const fs::path& folder, const CLSID& png) {
    Dashboard ui;
    ui.page = Page::pose;
    auto& s = ui.session;
    auto& edit = s.keyEdit;
    const auto run = [&](const std::optional<Request>& request) {
        return request && s.accept(runTrial(*request)) && s.clip() && !s.rejected();
    };
    TemporaryFile file(folder);
    if (!folder.empty() && !file.path()) return false;
    for (std::size_t i = 0; i < presets.size(); ++i) {
        af::Project p;
        p.controls.species = static_cast<af::Species>(i);
        p.physics.assisted = false;
        p.physics.muscleOnly = true;
        if (!af::presetProfile(p.controls.species, p.profile, true)) return false;
        for (bool prop : {false, true}) {
            p.controls.acting = prop;
            if (!run(s.open(p)) || !s.canEditPose()) return false;
            const int head = edit.joint;
            if (head <= 0 || s.reference(0).joints.at(head).name != "Head" ||
                s.selectPose(head, af::steps) || s.selectPose(-1, 0) ||
                !s.selectPose(0, 119) || edit.joint || !s.selectPose(head, 0)) return false;
            af::Pose preview;
            edit.degrees.y = 1;
            if (!s.previewPose(preview) || !s.trial.keys.empty() || s.trial.changed ||
                !run(s.editPose(false)) || !s.hasPoseKey() || !s.trial.changed || edit.changed() ||
                s.trial.keys.size() != 1 || s.editPose(false) ||
                af::length(preview.joints.at(head).position - s.reference(0).joints.at(head).position) > 1e-12)
                return false;
            if (!s.selectPose(head, 60) || edit.degrees.y != 1 || s.hasPoseKey()) return false;
            edit.degrees.y = -1;
            if (!run(s.editPose(false)) || !s.selectPose(head, 30) || edit.degrees.y != 0 ||
                !s.selectPose(head, 60) || edit.degrees.y != -1) return false;
            edit.degrees = {.5, -1, .25};
            const auto update = s.editPose(false);
            if (!update || s.editPose(true) || s.canEditPose() || !run(update) || s.trial.keys.size() != 2 ||
                !s.hasPoseKey() || !checkGlb(s, p.travel)) return false;

            if (!i && prop) {
                ui.fit();
                gd::Bitmap bitmap(1280, 800, PixelFormat32bppPARGB);
                {
                    gd::Graphics surface(&bitmap);
                    Paint paint(surface, 1);
                    ui.paint(paint, 1280, 800);
                    const auto angle = ui.hit({1140, 374});
                    if (surface.GetLastStatus() != gd::Ok || ui.hit({141, 80}).action != Action::page ||
                        ui.hit({1080, 124}).action != Action::selectKey ||
                        ui.hit({1160, 160}).action != Action::keyJoint ||
                        ui.hit({1180, 222}).action != Action::keyStep ||
                        ui.hit({1200, 465}).action != Action::deleteKey ||
                        angle.action != Action::keyY || angle.valueAt(0) != -180 || angle.valueAt(1) != 180 ||
                        angle.valueAt(.5) != 0 || angle.valueAt(angle.position(-1)) != -1) return false;
                    edit.degrees.y = 10;
                    ui.paint(paint, 1280, 800);
                    if (ui.hit({1100, 465}).action != Action::applyKey ||
                        ui.hit({1200, 465}).action == Action::deleteKey ||
                        ui.hit({1240, 270}).action != Action::resetKey) return false;
                    edit.degrees = edit.original;
                }
                if (!folder.empty()) {
                    fs::create_directories(folder / "editor");
                    if (bitmap.Save((folder / "editor/pose.png").c_str(), &png, nullptr) != gd::Ok) return false;
                }
            }
            const auto expected = projectText(s.project());
            if (!folder.empty()) {
                af::Project saved;
                if (!s.saveProject(file.path()) || !af::loadProject(file.path(), saved) ||
                    !run(s.open(std::move(saved))) || projectText(s.project()) != expected) return false;
            }
            const auto* prior = s.clip();
            const bool changed = s.trial.changed;
            edit.degrees.x = 181;
            if (s.editPose(false) || !s.rejected() || edit.changed() || s.clip() != prior ||
                projectText(s.project()) != expected || !s.selectPose(4, 0)) return false;

            // A direct knee override lifts the foot off its planned stance.
            // Reject the worker result and recover the exact keyed project.
            edit.degrees.y = 1;
            const auto invalid = s.editPose(false);
            if (!invalid || !s.accept(runTrial(*invalid)) || !s.rejected() || s.clip() != prior ||
                s.trial.changed != changed || edit.joint != 4 || edit.changed() || s.frame ||
                s.hasPoseKey() || projectText(s.project()) != expected || !s.selectPose(head, 60) ||
                !run(s.editPose(true)) || s.trial.keys.size() != 1 || s.hasPoseKey() ||
                s.editPose(true) || !s.selectPose(head, 0) || !run(s.editPose(true)) ||
                !s.trial.keys.empty() || !s.trial.changed) return false;
        }
    }
    // At capacity one can still update and delete an existing key. End of
    // playback is step zero. Selecting step 119 stays in the final cycle.
    af::Project full;
    full.physics.assisted = false;
    full.physics.muscleOnly = true;
    full.cycles = 2;
    for (int n = 0; n < static_cast<int>(af::max_keys); ++n)
        full.keys.push_back({n / af::steps, n % af::steps, {}});
    if (!run(s.open(full))) return false;
    s.seek(s.lastFrame());
    if (!s.hasPoseKey() || s.poseStep() || !s.selectPose(2, 119) || s.frame != s.lastFrame() - 1 ||
        s.editPose(false) || s.trial.keys.size() != af::max_keys || !s.selectPose(2, 0)) return false;
    edit.degrees.y = .1;
    if (!run(s.editPose(false)) || s.trial.keys.size() != af::max_keys || !run(s.editPose(true)) ||
        s.trial.keys.size() != af::max_keys - 1) return false;
    return run(s.switchTrial(af::Species::human, af::Movement::jump)) && !s.canEditPose() &&
           !s.editPose(false) && s.trial.keys.empty();
}

bool checkCalibration(Dashboard& ui, const auto& render) {
    auto& s = ui.session;
    auto& e = s.edits;
    s.trial = {};
    s.trial.physics.assisted = false;
    s.trial.physics.muscleOnly = true;
    if (!s.revise() || !e.add() || !s.revise() || s.estimate.matched || !s.estimate.apply(e) ||
        std::abs(e.route().capacity - 300) > 1e-9)
        return false;
    for (std::size_t i = 0; i < presets.size(); ++i) {
        s.trial.controls.species = static_cast<af::Species>(i);
        if (!s.revise() || !e.presetsFor(s.trial.controls.species, true)) return false;
        e.condition = {};
        if (!s.revise() || !s.estimate.matched) return false;
        // Name lookup must also work for routes beyond the relaxed preset count.
        s.select(e.profile.rig.count - 1);
        af::MuscleEstimate estimate;
        if (!s.estimate.matched || !af::estimateMuscle(s.estimate.input, estimate) ||
            std::abs(estimate.forceN - e.route().capacity) > 1e-9)
            return false;
        s.select(0);
        const auto original = e.route().capacity;
        s.estimate.input = {100, .001, 0};
        if (s.estimate.apply(e) || e.route().capacity != original) return false;
        s.estimate.reset(e);
        auto& stress = parameter(s, Action::stress);
        stress *= .9;
        if (e.route().capacity != original || !s.estimate.apply(e) ||
            std::abs(e.route().capacity - .9 * original) > 1e-9)
            return false;
        for (auto movement : {af::Movement::walk, af::Movement::jump, af::Movement::leap}) {
            s.trial.physics.movement = movement;
            for (bool acting : {false, true}) {
                s.trial.controls.acting = acting;
                const auto request = s.revise();
                if (!request || request->project.profile.rig.muscles[0].capacity != e.route().capacity ||
                    !s.accept(runTrial(*request)) || !s.clip() || (s.clip()->propMass > 0) != acting)
                    return false;
                if (!s.canExportJoint() || !s.monitorPoint()) return false;
                s.frame = af::steps / 3;
                const auto& f = *s.sample();
                if (!(f.muscles[0].tension > 0) || f.assistForce || f.motorWork || f.saturated ||
                    f.muscleScale != 1 || !s.clip()->frames.back().contacts)
                    return false;
                if (i == 0 && acting && movement == af::Movement::walk) {
                    if (!render(Page::estimate, L"estimate.png", Action::route) ||
                        ui.hit({1190, 525}).action != Action::applyEstimate)
                        return false;
                    const auto fibre = ui.hit({1140, 288});
                    if (!fibre.estimates() || fibre.action != Action::fibreLength || fibre.units != 1000 ||
                        std::abs(fibre.valueAt(fibre.position(.1)) - .1) > 1e-10)
                        return false;
                }
            }
        }
    }
    return true;
}

bool checkJointReport(const Session& s) {
    std::ostringstream csv;
    if (!s.canExportJoint() || !prepareExport(csv, s, Action::exportJointCsv)) return false;
    const auto rows = csv.view();
    const auto last =
        std::format("\n{},{},{},{},{},{},", s.trial.index(), static_cast<int>(s.trial.physics.movement),
                    int(s.trial.controls.acting), s.monitorPoint(), s.lastFrame(), s.clip()->ticks);
    return rows.starts_with("species,movement,loaded,point,step,tick,seconds,") &&
           std::count(rows.begin(), rows.end(), '\n') == s.lastFrame() + 1 && rows.find(last) != rows.npos;
}

bool checkWalkRuns(Dashboard& ui, const auto& render) {
    auto& s = ui.session;
    auto& t = s.trial;
    t = {};
    t.physics.assisted = false;
    t.physics.muscleOnly = true;
    t.walkCycles = af::max_walk_cycles;
    const int last = af::steps * af::max_walk_cycles;
    for (std::size_t i = 0; i < presets.size(); ++i) {
        t.controls.species = static_cast<af::Species>(i);
        if (!s.revise() || !s.edits.presetsFor(t.controls.species, true)) return false;
        s.edits.condition = {};
        auto& knee = s.edits.route();
        knee.onset = .55;
        knee.release = 1;
        knee.activationTime = .15;
        for (bool acting : {false, true}) {
            t.controls.acting = acting;
            const auto request = s.revise();
            const double duration = s.duration(), travel = s.travel();
            if (!request || s.clip() || s.canExportJoint() || s.firstLimitFrame() || s.lastFrame() != last ||
                !s.accept(runTrial(*request)) || !s.clip() || s.duration() != duration ||
                s.travel() != travel || (s.clip()->propMass > 0) != acting || !checkGlb(s, t.travel))
                return false;
            if (!s.monitor(acting ? s.reference(0).count : 3) || s.edits.condition.point ||
                s.firstLimitFrame() || !checkJointReport(s))
                return false;
            const auto& frames = s.clip()->frames;
            s.seek(af::steps - 1);
            const double dt = duration / last;
            s.togglePlayback();
            s.seekFirstLimit();
            s.advance(2.5 * dt, false);
            if (!s.playing || s.frame != af::steps + 1 || s.sample()->muscles[0].activation <= 0 ||
                &s.reference(s.frame) != &s.reference(1))
                return false;
            s.seek(last - 1);
            s.togglePlayback();
            s.advance(2.5 * dt, false);
            if (s.playing || s.frame != last || s.phase() != 1 || s.sample() != &frames.back() ||
                &s.reference(s.frame) != &s.reference(af::steps))
                return false;
            s.togglePlayback();
            if (s.frame != 0 || !s.playing) return false;
            s.seek(last - 1);
            s.togglePlayback();
            s.advance(2.5 * dt, true);
            if (!s.playing || s.frame != 1) return false;
            s.scrub(.95);
            if (s.playing || s.frame != last * 95 / 100 || s.sample() != &frames.at(s.frame)) return false;
            if (i == 0) {
                std::ostringstream csv;
                if (!af::writePhysicsCsv(csv, *s.clip())) return false;
                const auto rows = csv.view();
                const auto count = frames.size() * (frames.front().pose.count + std::size_t(acting));
                if (std::count(rows.begin(), rows.end(), '\n') != static_cast<std::ptrdiff_t>(count + 1) ||
                    rows.find(std::format("\n{},", last)) == rows.npos)
                    return false;
                if (acting && (!render(Page::pull, L"cycles.png", Action::route) ||
                               ui.hit({655, 30}).action != Action::cycles ||
                               ui.hit({655, 30}).index != af::max_walk_cycles ||
                               ui.hit({1245, 753}).action != Action::scrub))
                    return false;
            }
        }
    }

    // Switching to a one-shot solver at a late frame preserves the local pose
    // and clears the repeat count. Invalid counts leave the current trial intact.
    const auto* prior = s.clip();
    t.walkCycles = af::max_walk_cycles + 1;
    if (s.revise() || !s.rejected() || s.clip() != prior || t.walkCycles != af::max_walk_cycles) return false;
    const auto expected = s.frame % af::steps;
    for (const auto mode :
         {af::PhysicsSettings{}, af::PhysicsSettings{.assisted = false},
          af::PhysicsSettings{.assisted = false, .movement = af::Movement::jump, .muscleOnly = true},
          af::PhysicsSettings{.assisted = false, .movement = af::Movement::leap, .muscleOnly = true}}) {
        t.physics = mode;
        const auto request = s.revise();
        if (!request || s.frame != expected || s.lastFrame() != af::steps || !s.accept(runTrial(*request)) ||
            !s.clip() || s.clip()->cycles != 1)
            return false;
    }
    t.physics.movement = af::Movement::walk;
    if (!s.revise() || s.lastFrame() != af::steps || t.walkCycles != 1) return false;
    for (int count = 2; count < af::max_walk_cycles; ++count) {
        t.walkCycles = count;
        const auto request = s.revise();
        if (!request || !s.accept(runTrial(*request)) || !s.clip() || s.lastFrame() != count * af::steps ||
            s.clip()->cycles != count)
            return false;
    }
    return true;
}

bool checkInspection(Session& s) {
    const auto* trial = s.clip();
    const auto* sample = s.sample();
    const auto condition = s.edits.condition;
    const auto capacity = s.trial.tensionScale;
    if (!trial || !sample || condition.scale >= 1) return false;
    const auto activation = sample->activation;
    const auto tension = sample->tension;
    const auto unchanged = [&] {
        const auto& c = s.edits.condition;
        return !s.busy() && s.clip() == trial && c.point == condition.point &&
               c.channel == condition.channel && c.scale == condition.scale &&
               c.responseMs == condition.responseMs && s.trial.tensionScale == capacity &&
               sample->activation == activation && sample->tension == tension;
    };
    // Observe another rod, and then the grip. No re-simulation, reassignment
    // of the reduction, or change to even one channel is permitted.
    for (auto point : {condition.point, std::size_t{4}, sample->pose.count}) {
        if (!s.monitor(point) || s.monitor(0) || s.monitorPoint() != point || !unchanged() ||
            s.sample() != sample)
            return false;
        const auto readings = s.monitoredChannels();
        if (!readings || readings->activation != activation.at(point) ||
            readings->tension != tension.at(point) || !checkJointReport(s))
            return false;
    }
    s.seek(0);
    s.authored = true;
    s.togglePlayback();
    s.seekFirstLimit();
    if (!unchanged()) return false;
    const auto& last = trial->frames.back();
    const int stride = trial->ticks / s.lastFrame();
    return !s.playing && !s.authored && s.monitorPoint() == last.limit.point && s.frame >= 1 &&
           (s.frame - 1) * stride < last.limitTick && s.frame * stride >= last.limitTick &&
           s.sample()->limitTick == last.limitTick && trial->frames.at(s.frame - 1).limitTick == 0 &&
           checkJointReport(s);
}

bool checkEditor(Dashboard& ui, gd::Bitmap& bitmap, const CLSID& png, const fs::path& folder) {
    auto& s = ui.session;
    auto& e = s.edits;
    s.trial = {};
    s.trial.physics.assisted = false;
    s.trial.physics.muscleOnly = true;
    if (!s.revise()) return false;
    e.clear();
    if (!s.revise() || !e.add() || !s.revise()) return false;
    const auto initial = e.route();
    e.route().insertion = initial.origin;
    if (s.revise(true) || !s.rejected() || e.route().insertion.joint != initial.insertion.joint) return false;
    e.route().guide = {2, .5};
    if (!s.revise(true) || e.route().restLength == initial.restLength) return false;
    e.route().onset = e.route().release;
    if (s.revise() || !s.rejected() || e.route().onset != 0) return false;
    while (e.add()) {
    }
    if (e.profile.rig.count != af::max_muscles || !s.revise()) return false;
    e.remove();
    if (e.selected != af::max_muscles - 2 || !s.revise() || !e.presetsFor(af::Species::human)) return false;

    const auto render = [&](Page page, const wchar_t* name, Action expected) {
        ui.page = page;
        ui.resetView();
        ui.fit();
        {
            gd::Graphics surface(&bitmap);
            Paint paint(surface, 1);
            ui.paint(paint, 1280, 800);
            if (surface.GetLastStatus() != gd::Ok || ui.hit({1070, 157}).action != expected ||
                ui.hit({1090, 623}).action != Action::openProfile)
                return false;
        }
        if (folder.empty()) return true;
        fs::create_directories(folder / "editor");
        return bitmap.Save((folder / "editor" / name).c_str(), &png, nullptr) == gd::Ok;
    };
    s.trial.controls.acting = true;
    s.trial.tensionScale = .45;
    e.condition = {3, 0, .95, 2};
    auto request = s.revise();
    s.frame = af::steps;
    if (!request || !s.accept(runTrial(*request)) || !s.sample() || !s.sample()->limitTick ||
        !checkInspection(s) || !render(Page::drive, L"drive.png", Action::point) ||
        ui.hit({1090, 366}).action != Action::monitor || ui.hit({1090, 497}).action != Action::firstLimit ||
        ui.hit({1090, 533}).action != Action::exportJointCsv)
        return false;
    std::ostringstream joint;
    if (!prepareExport(joint, s, Action::exportJointCsv) || joint.view().empty() ||
        !checkExportReplacement(folder, joint.view()))
        return false;
    s.trial.tensionScale = 1;
    e.condition = {s.reference(0).count, 4, .85, 4};
    if (!s.revise() || !s.monitor(s.reference(0).count)) return false;
    s.trial.controls.acting = false;
    if (!s.revise() || s.monitor(s.reference(0).count) || s.monitorPoint() >= s.reference(0).count ||
        e.condition.point || e.condition.channel != -1 || e.condition.scale != 1 ||
        e.condition.responseMs != 4)
        return false;

    for (std::size_t i = 0; i < presets.size(); ++i) {
        s.trial.controls.species = static_cast<af::Species>(i);
        if (!s.revise() || e.profile.rig.species != s.trial.controls.species || e.route().excitation != 0)
            return false;
        e.route().excitation = .1;
        e.route().onset = .12;
        e.route().release = .72;
        e.changed = true;
        e.condition = {static_cast<std::size_t>(e.route().origin.joint), 0, .95};
        for (auto movement : {af::Movement::walk, af::Movement::jump, af::Movement::leap}) {
            s.trial.physics.movement = movement;
            for (bool acting : {false, true}) {
                s.trial.controls.acting = acting;
                request = s.revise();
                if (!request || request->project.physics.condition.scale != .95 ||
                    !s.accept(runTrial(*request)) || !s.clip() || !checkJointReport(s))
                    return false;
                s.frame = af::steps / 2;
                const auto& frames = s.clip()->frames;
                const auto& sample = s.sample()->muscles[0];
                if (frames[6].muscles[0].activation != 0 || !(sample.activation > 0 && sample.tension > 0) ||
                    !(frames.back().muscles[0].activation < sample.activation) || s.sample()->assistForce ||
                    s.sample()->motorWork)
                    return false;
                if (!i && acting && movement == af::Movement::walk) {
                    if (!render(Page::routes, L"route.png", Action::route) ||
                        ui.hit({1200, 525}).action != Action::presets || ui.hit({1200, 525}).index != 1 ||
                        !render(Page::pull, L"pull.png", Action::route))
                        return false;
                    const auto bar = ui.hit({1090, 218});
                    if (bar.action != Action::excitation || !bar.slider() || bar.valueAt(.5) != .5 ||
                        !ui.hit({1190, 194}).number)
                        return false;
                }
            }
        }
    }
    s.trial.controls.species = af::Species::human;
    s.trial.physics.muscleOnly = false;
    request = s.revise();
    if (!request || request->project.physics.condition.point != 0 || e.condition.scale != .95 ||
        e.route().excitation != .1 || !e.changed)
        return false;
    s.markSaved();
    return !e.changed && s.unsavedProfiles() && checkCalibration(ui, render) && checkWalkRuns(ui, render);
}

// Exercise the renderer with identical bindings and deliberately
// misleading display names. A free bone called Face must remain visible.
bool checkRoles(af::Species species, const af::Pose& pose) {
    if (!pose.design || pose.design->bones.back().source != -1) return false;
    auto renamed = std::make_shared<af::RigDesign>(*pose.design);
    af::Pose copy = pose;
    copy.design = renamed;
    for (std::size_t i = 0; i < copy.count; ++i) {
        auto& name = renamed->bones[i].name;
        name = i + 1 == copy.count ? "Face" : std::format("Part {}", i);
        copy.joints[i].name = name;
    }
    Extent extent;
    extent.include(pose, 0);
    const Projection projection(extent, {}, {0, 0, 480, 360});
    const auto render = [&](const af::Pose& p, std::vector<BYTE>& pixels) {
        gd::Bitmap bitmap(480, 360, 480 * 4, PixelFormat32bppPARGB, pixels.data());
        if (bitmap.GetLastStatus() != gd::Ok) return false;
        gd::Graphics surface(&bitmap);
        Paint g(surface, 1);
        drawSkeleton(g, projection, p, 0, species);
        return surface.GetLastStatus() == gd::Ok;
    };
    std::vector<BYTE> a(480 * 360 * 4), b(a.size());
    return render(pose, a) && render(copy, b) && a == b &&
           std::any_of(a.begin(), a.end(), [](BYTE v) { return v != 0; });
}

bool checkRigDesigner(const fs::path& folder, const CLSID& png) {
    Dashboard ui;
    auto& s = ui.session;
    const auto run = [&](const std::optional<Request>& request) {
        return request && s.accept(runTrial(*request)) && !s.rejected() && s.clip();
    };
    if (!run(s.revise())) return false;
    for (std::size_t i = 0; i < presets.size(); ++i) {
        const auto species = static_cast<af::Species>(i);
        if (i && !run(s.switchTrial(species))) return false;
        const auto original = projectText(s.project());
        for (bool scaffold : {false, true}) {
            auto p = s.project();
            if (!createRig(p, "Rig lab", scaffold)) return false;
            p.controls.acting = true;
            p.physics.assisted = false;
            p.physics.muscleOnly = true;
            const auto n = p.controls.design->bones.size();
            if (scaffold && n != (i < 2 ? 13u : 23u)) return false;
            p.physics.condition = {n, -1, .99, 2};
            if (!run(s.open(p, true)) || !s.monitor(n) || !s.hasCustom() || !s.unsavedProjects()) return false;
            auto design = *s.trial.controls.design;
            design.bones.push_back({"Crest", 2, -1, {-.1, 0, .18}, .03, .1});
            if (!run(s.editDesign(design)) || s.monitorPoint() != n + 1 || s.edits.condition.point != n + 1 ||
                s.sample()->pose.joints[n].name != "Crest" || !s.canTrimDesign() || !checkGlb(s, p.travel))
                return false;
            if (!checkRoles(species, s.sample()->pose)) return false;
            if (i == 0 && !scaffold) {
                auto& a = ui.comparison;
                if (!a.capture(s.clip()) || !a.visible || a.capture(nullptr) || !a.captured()) return false;
                const auto same = a.compare(s.clip(), 40);
                if (!same || same->distance != 0 || same->center != 0 ||
                    a.compare(s.clip(), af::steps + 1)) return false;
                if (!run(s.switchSlot(customSlot, af::Movement::jump))) return false;
                if (a.matches(s.clip())) return false;
                design.bones.back().mass = .2;
                if (!run(s.editDesign(design)) || !run(s.switchSlot(customSlot, af::Movement::walk)) ||
                    s.trial.controls.design->bones.back().mass != .2) return false;
                s.seek(40);
                const auto delta = a.compare(s.clip(), s.frame);
                if (!delta || delta->distance <= 0 || delta->center <= 0 ||
                    a.pose(40).design->bones.back().mass != .1) return false;
                const auto shift = af::length(a.pose(40).joints.at(delta->joint).position -
                                              s.sample()->pose.joints.at(delta->joint).position);
                if (shift != delta->distance) return false;
                ui.selectedBone = n;
                ui.page = Page::design;
                ui.fit();
                gd::Bitmap bitmap(1280, 800, PixelFormat32bppPARGB);
                {
                    gd::Graphics surface(&bitmap);
                    Paint paint(surface, 1);
                    ui.paint(paint, 1280, 800);
                    if (!paint.paragraphsFit() || ui.hit({49, 83}).action != Action::design ||
                        ui.hit({260, 126}).action != Action::captureA ||
                        ui.hit({333, 126}).action != Action::ghostA ||
                        ui.hit({412, 126}).action != Action::clearA ||
                        ui.hit({1080, 465}).action != Action::appendBone ||
                        ui.hit({1210, 465}).action != Action::trimBone ||
                        ui.hit({1200, 511}).action != Action::grip) return false;
                }
                if (!folder.empty() &&
                    bitmap.Save((folder / "editor" / "rig-designer.png").c_str(), &png, nullptr) != gd::Ok)
                    return false;
                ui.page = Page::trial;
                const auto accepted = projectText(s.project());
                design.size = 1.03;
                const auto rejected = s.editDesign(design);
                if (!rejected || !s.accept({rejected->revision, nullptr}) || !s.rejected() ||
                    projectText(s.project()) != accepted) return false;
                const auto retained = a.compare(s.clip(), s.frame);
                if (!retained || retained->distance != delta->distance) return false;
                a.clear();
                if (a.captured() || a.visible || a.compare(s.clip(), s.frame)) return false;
                design.size = 1;
            }
            design.bones.pop_back();
            if (!run(s.editDesign(design)) || s.edits.condition.point != n || s.canTrimDesign()) return false;
            const auto saved = projectText(s.project());
            if (!run(s.switchTrial(species)) || projectText(s.project()) != original ||
                !run(s.switchSlot(customSlot)) || projectText(s.project()) != saved ||
                !run(s.switchTrial(species))) return false;
        }
    }
    return true;
}

bool checkHelp(const fs::path& folder, const CLSID& png) {
    Dashboard ui;
    auto& s = ui.session;
    s.trial.physics.assisted = false;
    s.trial.physics.muscleOnly = true;
    const auto request = s.revise();
    if (!request || !s.accept(runTrial(*request)) || !s.clip()) return false;
    ui.fit();
    const auto* trial = s.clip();
    const auto project = projectText(s.project());
    const auto frame = s.frame;
    s.playing = true;
    if (!ui.helpKey(VK_F1, false) || !ui.helpKey(VK_F1, true) || !ui.helpOpen() ||
        !ui.helpKey(VK_SPACE, false) || !ui.helpKey('P', false) || !ui.helpKey(VK_ESCAPE, false) ||
        ui.helpOpen() || !s.playing || ui.helpKey(VK_SPACE, false)) return false;
    s.playing = false;
    ui.page = Page::pose;
    s.keyEdit.degrees.y = 1;
    if (!folder.empty()) fs::create_directories(folder / "editor");
    // Cover both header layouts and the smallest supported drawing scale.
    for (const auto width : {1080, 1280, 1320, 1440}) {
        const float scale = width == 1080 ? .75f : 1.f;
        const float w = static_cast<float>(width);
        const bool tight = width == 1080 || width == 1320;
        const Point help{w - (tight ? 376 : 445), 28};
        gd::Bitmap bitmap(static_cast<int>(w * scale), static_cast<int>(800 * scale), PixelFormat32bppPARGB);
        const auto render = [&] {
            gd::Graphics surface(&bitmap);
            Paint paint(surface, scale);
            ui.paint(paint, w, 800);
            return paint.paragraphsFit() && surface.GetLastStatus() == gd::Ok;
        };
        if (!render() || ui.hit(help).action != Action::help ||
            ui.hit({655, 30}).action != Action::cycles ||
            ui.hit({w - 167, 28}).action != Action::exportGlb ||
            ui.hit({w - 70, 28}).action != Action::exportCsv) {
            std::fprintf(stderr, "Header hit test failed at width %d\n", width);
            return false;
        }
        ui.toggleHelp();
        if (ui.hit({24, 119}).action != Action::none || !ui.helpKey(VK_HOME, false)) return false;
        const float x = (w - 986) / 2;
        for (int topic = 0; topic < static_cast<int>(std::size(helpTopics)); ++topic) {
            if (!render() || ui.helpTopic() != topic || ui.hit({24, 119}).action != Action::none ||
                ui.hit({w - 100, 30}).action != Action::none ||
                ui.hit({x + 900, 114}).action != Action::help) {
                std::fprintf(stderr, "Help topic %d failed at width %d\n", topic + 1, width);
                return false;
            }
            const auto row = ui.hit({x + 48, 177 + 41.f * topic});
            if (row.action != Action::helpTopic || row.index != topic) return false;
            if (!folder.empty() && width == 1280 &&
                bitmap.Save((folder / "editor" / std::format(L"help-{:02}.png", topic + 1)).c_str(),
                            &png, nullptr) != gd::Ok) return false;
            if (!ui.helpKey(VK_RIGHT, false)) return false;
        }
        const int last = static_cast<int>(std::size(helpTopics)) - 1;
        if (ui.helpTopic() != last) return false;
        ui.scrollHelp(WHEEL_DELTA / 2);
        if (ui.helpTopic() != last) return false;
        ui.scrollHelp(WHEEL_DELTA / 2);
        if (ui.helpTopic() != last - 1 || !ui.helpKey(VK_ESCAPE, false) || ui.helpOpen() ||
            ui.hit({x + 900, 114}).action != Action::none || !render() ||
            ui.hit(help).action != Action::help) return false;
    }
    return ui.page == Page::pose && s.keyEdit.degrees.y == 1 && !s.playing && s.frame == frame &&
           s.clip() == trial && projectText(s.project()) == project;
}

// The smoke path uses exactly the same trial transaction and GDI+ drawing
// code as the interactive application. No HWND or desktop session is needed.
int smoke(std::wstring_view args) {
    const auto start = args.find_first_not_of(L" \"\t");
    fs::path folder;
    if (start != std::wstring_view::npos) {
        folder = args.substr(start, args.find_last_not_of(L" \"\t") - start + 1);
        fs::create_directories(folder);
    }
    if (!checkWorker()) return 5;
    Dashboard ui;
    gd::Bitmap bitmap(1280, 800, PixelFormat32bppPARGB);
    const CLSID png{0x557cf406, 0x1a04, 0x11d3, {0x9a, 0x73, 0x00, 0x00, 0xf8, 0x1e, 0xf3, 0x2e}};
    if (!checkRecordings(folder, bitmap, png)) return 16;
    if (!checkHelp(folder, png)) return 14;
    if (!checkRigDesigner(folder, png)) return 15;
    if (!checkProjects(folder, png)) return 12;
    if (!checkPoseEditor(folder, png)) return 13;
    auto& s = ui.session;
    const auto obsolete = s.revise();
    if (!obsolete) return 2;
    s.trial.controls.lift = -1;
    if (s.revise() || !s.rejected() || s.trial.controls.lift != 1) return 2;
    int failures = 0;
    for (int movement = 0; movement < 3; ++movement) {
        s.trial.physics.movement = static_cast<af::Movement>(movement);
        for (std::size_t i = 0; i < presets.size(); ++i) {
            for (bool acting : {false, true}) {
                s.trial.controls.species = static_cast<af::Species>(i);
                s.trial.controls.acting = acting;
                s.trial.physics.assisted = true;
                s.trial.physics.muscleOnly = false;
                const auto guided = s.revise();
                if (!guided || !s.accept(runTrial(*guided)) || !s.clip()) return 2;
                s.trial.physics.assisted = false;
                s.trial.physics.muscleOnly = true;
                const auto request = s.revise();
                if (!request || s.accept({obsolete->revision, nullptr})) return 2;
                if (!s.accept(runTrial(*request)) || !s.clip()) {
                    std::fprintf(stderr, "Failed movement=%d rig=%zu acting=%d\n", movement, i, int(acting));
                    ++failures;
                }
                s.frame = movement ? af::steps / 2 : acting ? 49 : 6;
                if (s.clip() && (s.sample()->peakTension <= 0 || s.sample()->motorWork != 0 ||
                                 s.sample()->assistForce != 0 || s.sample()->saturated))
                    return 5;
                ui.resetView();
                ui.fit();
                {
                    gd::Graphics surface(&bitmap);
                    Paint g(surface, 1);
                    ui.paint(g, 1280, 800);
                    if (surface.GetLastStatus() != gd::Ok || ui.hit({24, 119}).action != Action::rig ||
                        ui.hit({110, 700}).action != Action::play ||
                        ui.hit({223, 30}).action != Action::openProject ||
                        ui.hit({293, 30}).action != Action::saveProject ||
                        ui.hit({1070, 30}).action != Action::exportGlb ||
                        ui.hit({1190, 30}).action != Action::exportCsv ||
                        ui.hit({145, 494}).action != Action::reset ||
                        ui.hit({1200, 83}).action != Action::travel)
                        return 3;
                }
                if (!folder.empty()) {
                    const auto file = std::format(L"{}-{}-{}.png", s.trial.preset().filename,
                                                  std::array{L"walk", L"jump", L"leap"}.at(movement),
                                                  acting ? L"act" : L"plain");
                    if (bitmap.Save((folder / file).c_str(), &png, nullptr) != gd::Ok) return 4;
                }
            }
        }
    }
    if (failures) return 10;
    return checkEditor(ui, bitmap, png, folder) ? 0 : 11;
}
} // namespace
} // namespace lab

int WINAPI wWinMain(HINSTANCE instance, HINSTANCE, LPWSTR arguments, int show) {
    const std::wstring_view args(arguments);
    const bool testing = args == L"--smoke" || args.starts_with(L"--smoke ");
    try {
        lab::DrawingRuntime drawing;
        if (testing) return lab::smoke(args.substr(7));
        return lab::runWindow(instance, show);
    } catch (...) {
        if (!testing)
            MessageBoxW(nullptr, L"Unable to start Physics Lab. Check available memory.", lab::title,
                        MB_ICONERROR);
        return 1;
    }
}
