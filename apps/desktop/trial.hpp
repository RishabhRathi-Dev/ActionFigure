#pragma once

#include <af/anatomy.hpp>
#include <af/csv.hpp>
#include <af/jump.hpp>
#include <af/motion.hpp>
#include <af/project.hpp>

#include <algorithm>
#include <array>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
#include <string>
#include <string_view>
#include <thread>
#include <utility>
#include <vector>

namespace lab {
struct Preset {
    std::wstring_view name;
    std::wstring_view action;
    std::wstring_view filename;
};
inline constexpr std::array<Preset, 6> presets{{
    {L"Human", L"Sword slash", L"human"},
    {L"Dinosaur", L"Stone lift", L"dinosaur"},
    {L"Crocodile", L"Fish shake", L"crocodile"},
    {L"Cheetah", L"Fish snatch", L"cheetah"},
    {L"Giraffe", L"Grass pluck", L"giraffe"},
    {L"Elephant", L"Tree lift", L"elephant"},
}};
// A custom skeleton never borrows a template's pose keys, trial or muscle slot.
inline constexpr std::size_t customSlot = presets.size();

// Preserve the required driver order on a bare scaffold. The compact
// skeleton starts with a chest grip and no keys or muscle attachments.
inline bool createRig(af::Project& p, std::string name, bool scaffold) {
    if (p.controls.design) return false;
    const auto species = p.controls.species;
    af::RigDesign design;
    if (!af::describeRig(species, design)) return false;
    design.name = std::move(name);
    if (scaffold) {
        std::array<int, af::max_joints> indices{};
        indices.fill(-1);
        std::vector<af::RigBone> bones;
        for (auto& b : design.bones) {
            if (!af::requiredSource(species, b.source)) continue;
            if (b.parent >= 0) b.parent = indices.at(b.parent);
            indices.at(b.source) = static_cast<int>(bones.size());
            bones.push_back(std::move(b));
        }
        design.bones = std::move(bones);
        design.grip = indices[2];
    }
    if (!af::validRig(species, design)) return false;
    if (scaffold) {
        p = {};
        p.controls.species = p.profile.rig.species = species;
    }
    p.controls.design = std::make_shared<const af::RigDesign>(std::move(design));
    return true;
}

struct Trial {
    af::Controls controls;
    af::PhysicsSettings physics;
    double speed{1};
    double tensionScale{1};
    double kick{}; // change in lateral momentum divided by total mass (m/s)
    int walkCycles{1};
    bool travel{};
    bool changed{};
    std::vector<af::Key> keys;
    bool canRepeat() const noexcept { return physics.movement == af::Movement::walk && physics.muscleOnly; }
    int cycles() const noexcept { return canRepeat() ? walkCycles : 1; }
    std::size_t index() const { return controls.design ? customSlot : static_cast<std::size_t>(controls.species); }
    const Preset& preset() const { return presets.at(static_cast<std::size_t>(controls.species)); }

    af::Project project(const af::MuscleProfile& profile, af::DriveCondition condition) const {
        auto settings = physics;
        settings.capacity = settings.muscleOnly ? tensionScale : 1;
        settings.condition = settings.muscleOnly ? condition : af::DriveCondition{};
        return {controls, settings, profile, keys, speed, kick, cycles(), travel};
    }

    static Trial from(const af::Project& project) {
        Trial t;
        t.controls = project.controls;
        t.physics = project.physics;
        t.speed = project.speed;
        t.tensionScale = project.physics.capacity;
        // These are edited separately so switching drives keeps the user's values.
        t.physics.capacity = 1;
        t.physics.condition = {};
        t.kick = project.kick;
        t.walkCycles = project.cycles;
        t.travel = project.travel;
        t.keys = project.keys;
        return t;
    }
};

// Labels and selection are UI state. The worker receives a bounded copy of
// the validated route data and never borrows an editable profile.
struct MuscleEdits {
    af::MuscleProfile profile;
    af::DriveCondition condition{};
    std::size_t selected{};
    bool changed{};

    af::Muscle& route() { return profile.rig.muscles.at(selected); }

    bool presetsFor(af::Species species, bool anatomical = false, const af::RigPtr& design = {}) {
        if (!af::presetProfile(species, profile, anatomical, design)) return false;
        selected = 0;
        changed = false;
        return true;
    }
    bool add(const af::RigPtr& design = {}) {
        auto& rig = profile.rig;
        if (rig.count >= af::max_muscles) return false;
        af::MuscleProfile defaults;
        if (!rig.count && (!af::presetProfile(rig.species, defaults, false, design) || !defaults.rig.count))
            return false;
        auto next = rig.count ? route() : defaults.rig.muscles[0];
        next.excitation = next.stiffness = next.damping = 0;
        selected = rig.count++;
        route() = next;
        profile.names[selected] = "Muscle " + std::to_string(rig.count);
        return true;
    }
    void remove() {
        auto& rig = profile.rig;
        if (selected >= rig.count) return;
        for (std::size_t i = selected + 1; i < rig.count; ++i) {
            rig.muscles[i - 1] = rig.muscles[i];
            profile.names[i - 1] = std::move(profile.names[i]);
        }
        rig.muscles[--rig.count] = {};
        profile.names[rig.count].clear();
        if (selected && selected == rig.count) --selected;
    }
    void clear() {
        const auto species = profile.rig.species;
        profile = {};
        profile.rig.species = species;
        selected = 0;
    }
};

// Estimator inputs are temporary. Only the resulting force can enter the
// profile or reach the worker, and only after an explicit Apply operation.
struct CapacityEstimate {
    af::MuscleArchitecture input{.106, .1, 0, 300000};
    bool matched{};

    void reset(const MuscleEdits& edits, const af::RigPtr& design = {}) {
        *this = {};
        const auto& profile = edits.profile;
        if (edits.selected >= profile.rig.count) return;
        af::Pose pose;
        af::AnatomicalProfile anatomy;
        const auto species = profile.rig.species;
        if (!af::sample({.species = species, .design = design}, pose) ||
            !af::anatomicalMuscles(species, pose, anatomy)) return;
        for (std::size_t i = 0; i < anatomy.rig.count; ++i) {
            if (anatomy.names[i] == profile.names.at(edits.selected)) {
                input = anatomy.inputs[i];
                matched = true;
                return;
            }
        }
    }
    bool apply(MuscleEdits& edits) const {
        af::MuscleEstimate value;
        if (edits.selected >= edits.profile.rig.count || !af::estimateMuscle(input, value)) return false;
        if (edits.route().capacity == value.forceN) return false;
        edits.route().capacity = value.forceN;
        edits.changed = true;
        return true;
    }
};

// Rotation handles are temporary. Only an explicit Add or Update changes
// trial keys. Joint selection and the interpolated angles stay in Lab.
struct PoseEdits {
    int joint{-1};
    af::Vec3 degrees{};
    af::Vec3 original{};

    bool changed() const noexcept {
        return degrees.x != original.x || degrees.y != original.y || degrees.z != original.z;
    }
    auto find(auto& keys, int step) const {
        return std::find_if(keys.begin(), keys.end(), [&](const auto& k) {
            return k.joint == joint && k.step == step;
        });
    }
    bool modify(std::vector<af::Key>& keys, int step, bool remove) const {
        const auto current = find(keys, step);
        if (remove) {
            if (current == keys.end()) return false;
            keys.erase(current);
        } else if (current != keys.end()) {
            if (!changed()) return false;
            current->degrees = degrees;
        } else {
            if (keys.size() >= af::max_keys) return false;
            keys.push_back({joint, step, degrees});
        }
        return true;
    }
};

struct Request {
    std::uint64_t revision{};
    af::Project project;
};

struct Result {
    std::uint64_t revision{};
    std::unique_ptr<af::PhysicsClip> clip;
};

// Keep solver inputs private. Neither trial execution nor the worker has
// access to the editor state, window handle, or a previously published take.
inline Result runTrial(const Request& request) noexcept {
    try {
        auto clip = std::make_unique<af::PhysicsClip>();
        if (af::simulateProject(request.project, *clip) && clip->cycles == request.project.cycles &&
            clip->frames.size() == static_cast<std::size_t>(af::steps * clip->cycles + 1)) {
            return {request.revision, std::move(clip)};
        }
    } catch (...) {
        // The worker may run out of memory while building an offline clip.
        // Treat that as a rejected job. Never unwind a thread entry point.
    }
    return {request.revision, nullptr};
}

// One worker and two bounded mailboxes. Coalesce repeated slider requests.
// The worker joins before the mutex, callback state and mailboxes are destroyed.
class Worker final {
    std::mutex mutex_;
    std::condition_variable pending_;
    std::optional<Request> queued_;
    std::optional<Result> ready_;
    bool closed_{};
    std::jthread worker_{[this] { process(); }};

    void process() {
        std::unique_lock lock(mutex_);
        for (;;) {
            pending_.wait(lock, [this] { return closed_ || queued_; });
            if (closed_) return;
            const Request request = std::move(*queued_);
            queued_.reset();
            lock.unlock();
            auto result = runTrial(request);
            lock.lock();
            if (!closed_ && !queued_) ready_ = std::move(result);
        }
    }

  public:
    Worker() = default;
    Worker(const Worker&) = delete;
    Worker& operator=(const Worker&) = delete;
    ~Worker() {
        {
            std::lock_guard lock(mutex_);
            closed_ = true;
        }
        pending_.notify_one();
    }

    void submit(Request next) {
        {
            std::lock_guard lock(mutex_);
            ready_.reset();
            queued_ = std::move(next);
        }
        pending_.notify_one();
    }

    std::optional<Result> collect() {
        std::lock_guard lock(mutex_);
        return std::exchange(ready_, std::nullopt);
    }
};

// All mutable state below belongs to the UI thread. The reference is sampled
// immediately while each trial runs. Obsolete replies can never be exported.
class Session final {
    std::uint64_t revision_{};
    Trial accepted_;
    std::array<MuscleEdits, customSlot + 1> profiles_{};
    struct Draft {
        Trial settings;
        af::DriveCondition condition;
    };
    using Motions = std::array<std::optional<Draft>, 3>;
    std::array<Motions, customSlot + 1> drafts_{};
    std::array<af::Movement, customSlot + 1> latest_{};
    // An import owns an independent candidate while the worker runs.
    // A failed import cannot alter an accepted preview or another rig's edits.
    struct Opening {
        Trial trial;
        MuscleEdits edits;
    };
    std::optional<Opening> opening_;
    bool rejected_{};
    std::vector<af::Pose> reference_, staged_;
    std::unique_ptr<const af::PhysicsClip> clip_;
    bool busy_{};
    double cursor_{};
    // Inspection is independent of the local reduction. This UI selection
    // never enters either the solver request or a saved muscle profile.
    std::size_t monitored_{};

    // Hold exactly one last good state across coalesced slider changes. Heavy
    // pose and simulation arrays move between owners without a deep copy.
    struct Retained {
        Trial trial;
        decltype(profiles_) profiles;
        decltype(drafts_) drafts;
        decltype(latest_) latest;
        CapacityEstimate estimate;
        std::vector<af::Pose> reference;
        std::unique_ptr<const af::PhysicsClip> clip;
        std::size_t monitored;
        int poseJoint;
        int frame;
    };
    std::unique_ptr<Retained> retained_;

    void retain() {
        if (!clip_) return;
        retained_ = std::make_unique<Retained>(accepted_, profiles_, drafts_, latest_, estimate,
                                               std::move(reference_), std::move(clip_), monitored_,
                                               keyEdit.joint, frame);
    }

    void restore() {
        auto prior = std::move(retained_);
        accepted_ = std::move(prior->trial);
        profiles_ = std::move(prior->profiles);
        drafts_ = std::move(prior->drafts);
        latest_ = prior->latest;
        estimate = prior->estimate;
        reference_ = std::move(prior->reference);
        clip_ = std::move(prior->clip);
        monitored_ = prior->monitored;
        keyEdit.joint = prior->poseJoint;
        trial = accepted_;
        edits = profiles_.at(trial.index());
        seek(prior->frame);
    }

    bool validMonitor(std::size_t point) const noexcept {
        if (!point || reference_.empty()) return false;
        const auto& pose = reference_.front();
        return point < pose.count || (point == pose.count && pose.prop.kind != af::Prop::none);
    }

    // A seam is the preceding stride's endpoint in the preview adapter.
    static int localFrame(int position) noexcept { return position > 0 ? 1 + (position - 1) % af::steps : 0; }

    void refreshPose(bool reset = false) noexcept {
        if (reference_.empty() || !walking()) return;
        const auto& rig = reference_.front();
        if (reset || keyEdit.joint < 0 || static_cast<std::size_t>(keyEdit.joint) >= rig.count) {
            keyEdit.joint = 0;
            for (std::size_t i = 0; i < rig.count; ++i)
                if (rig.joints[i].name == "Head") {
                    keyEdit.joint = static_cast<int>(i);
                    break;
                }
            if (!trial.keys.empty()) keyEdit.joint = trial.keys.front().joint;
        }
        af::Take take;
        keyEdit.original = !trial.keys.empty() && take.replace(trial.controls, trial.keys)
                            ? take.angles(keyEdit.joint, double(poseStep()) / af::steps)
                            : af::Vec3{};
        keyEdit.degrees = keyEdit.original;
    }

    bool prepareMuscles(bool fit) {
        auto& rig = edits.profile.rig;
        if (rig.species != trial.controls.species || rig.count > af::max_muscles ||
            (rig.count && edits.selected >= rig.count))
            return false;
        af::BodyModel body;
        af::Pose neutral;
        // Keep fitted slack lengths independent of the current animation,
        // prop or frame, using the same neutral reference as Studio.
        if (!af::sample({.species = rig.species, .design = trial.controls.design}, neutral) ||
            !af::compileBody(rig.species, neutral, 1, body) ||
            (fit && (!rig.count || !af::fitMuscle(body, neutral, edits.route()))) ||
            !af::validMuscleProfile(body, neutral, rig))
            return false;
        auto& c = edits.condition;
        // A removed prop no longer has an incoming grip rod.
        if (c.point == body.count && !trial.controls.acting) c = {.responseMs = c.responseMs};
        af::PhysicsSettings test;
        test.assisted = false;
        test.muscleOnly = true;
        test.capacity = trial.tensionScale;
        test.condition = c;
        return c.point < body.count + std::size_t(trial.controls.acting) && af::valid(test);
    }

    // Stage all 121 target poses before changing the visible take. This avoids
    // throwing from WM_PAINT if a proposed edit makes a pose unreachable.
    bool buildReference(const Trial& candidate) {
        af::Take take;
        const bool walk = candidate.physics.movement == af::Movement::walk;
        if (walk ? !take.replace(candidate.controls, candidate.keys) : !candidate.keys.empty()) return false;
        staged_.resize(af::steps + 1);
        for (int i = 0; i <= af::steps; ++i) {
            auto& pose = staged_[i];
            auto control = candidate.controls;
            control.phase = double(i) / af::steps;
            if (walk) {
                if (!take.evaluate(control.phase, pose, af::FootPlacement::preserveGait)) return false;
            } else {
                if (!af::jumpTarget(control, candidate.physics, pose)) return false;
                for (std::size_t j = 0; j < pose.count; ++j)
                    pose.joints[j].position.x -= control.phase * pose.travel;
            }
        }
        return true;
    }

    std::optional<Draft>& slot(std::size_t rig, af::Movement motion) {
        return drafts_.at(rig).at(static_cast<std::size_t>(motion));
    }

    // Each motion keeps its own keys, retiming and control values. The
    // authored muscles remain shared across all motions of a given species.
    void publishInputs(bool opened) {
        const bool rigChanged = trial.index() != accepted_.index();
        const auto& prior = profiles_.at(accepted_.index());
        const bool switched = rigChanged || trial.physics.movement != accepted_.physics.movement;
        if (switched && (retained_ || !reference_.empty()))
            slot(accepted_.index(), accepted_.physics.movement) = Draft{accepted_, prior.condition};
        // Replacing the custom design invalidates every prior motion slot.
        // Never pass keys or a prop condition to a different topology.
        if (opened && trial.controls.design) drafts_[customSlot] = {};
        slot(trial.index(), trial.physics.movement).reset();
        latest_.at(trial.index()) = trial.physics.movement;
        staged_.swap(reference_);
        if (opened || rigChanged || !validMonitor(monitored_)) {
            const auto& pose = reference_.front();
            monitored_ = 1;
            for (std::size_t i = 1; i < pose.count; ++i) {
                if (pose.joints[i].name == "Left ankle") {
                    monitored_ = i;
                    break;
                }
            }
        }
        if (opened || rigChanged || edits.selected != prior.selected ||
            edits.profile.rig.count != prior.profile.rig.count ||
            (edits.profile.rig.count &&
             edits.profile.names.at(edits.selected) != prior.profile.names.at(prior.selected)))
            estimate.reset(edits, trial.controls.design);
        accepted_ = trial;
        if (frame > lastFrame()) {
            frame = localFrame(frame);
            cursor_ = frame;
        }
        refreshPose(opened || rigChanged);
        edits.profile.rig.revision = revision_;
        profiles_.at(trial.index()) = edits;
    }

  public:
    Trial trial;
    MuscleEdits edits;
    CapacityEstimate estimate;
    PoseEdits keyEdit;
    int frame{6};
    bool authored{};
    bool ghost{true};
    bool forces{true};
    bool playing{};

    Session() {
        for (std::size_t i = 0; i < presets.size(); ++i)
            if (!profiles_[i].presetsFor(static_cast<af::Species>(i)))
                throw std::runtime_error("Muscle presets unavailable");
        edits = profiles_.front();
        estimate.reset(edits);
    }

    std::optional<Request> revise(bool fit = false, bool changed = false,
                                  std::optional<af::DriveCondition> condition = {}) {
        if (opening_) return std::nullopt;
        trial.controls.phase = 0;
        if (!trial.canRepeat()) trial.walkCycles = 1;
        if (trial.index() != accepted_.index() && trial.index() < profiles_.size())
            edits = profiles_[trial.index()];
        if (condition) edits.condition = *condition;
        rejected_ = trial.walkCycles < 1 || trial.walkCycles > af::max_walk_cycles || !buildReference(trial) ||
                    !prepareMuscles(fit);
        if (rejected_) {
            if (reference_.empty()) throw std::runtime_error("Default rig unavailable");
            trial = accepted_;
            edits = profiles_.at(trial.index());
            return std::nullopt;
        }
        retain();
        trial.changed |= changed;
        ++revision_;
        publishInputs(false);
        busy_ = true;
        return Request{revision_, project()};
    }

    af::Project project() const { return trial.project(edits.profile, edits.condition); }

    bool wouldReplaceEdits(const af::Project& candidate) {
        if (candidate.controls.design) {
            if (profiles_[customSlot].changed || (trial.index() == customSlot && trial.changed)) return true;
            for (const auto& draft : drafts_[customSlot])
                if (draft && draft->settings.changed) return true;
            return false;
        }
        const auto species = candidate.controls.species;
        const auto movement = candidate.physics.movement;
        if (profiles_.at(static_cast<std::size_t>(species)).changed) return true;
        const auto index = static_cast<std::size_t>(species);
        if (index == trial.index() && movement == trial.physics.movement) return trial.changed;
        const auto& draft = slot(index, movement);
        return draft && draft->settings.changed;
    }

    bool opening() const noexcept { return opening_.has_value(); }

    std::optional<Request> open(af::Project candidate, bool changed = false) {
        if (busy_ || candidate.keys.size() > af::max_keys || candidate.controls.species > af::Species::elephant ||
            candidate.physics.movement > af::Movement::leap || candidate.cycles < 1 ||
            candidate.cycles > af::max_walk_cycles) return std::nullopt;
        auto next = Trial::from(candidate);
        next.changed = changed;
        if (!buildReference(next)) return std::nullopt;
        opening_.emplace(Opening{std::move(next), {candidate.profile, candidate.physics.condition}});
        busy_ = true;
        return Request{++revision_, std::move(candidate)};
    }

    std::optional<Request> switchTrial(af::Species rig, std::optional<af::Movement> motion = {}) {
        if (rig > af::Species::elephant) return std::nullopt;
        return switchSlot(static_cast<std::size_t>(rig), motion);
    }

    bool hasCustom() const noexcept {
        return trial.controls.design ||
               drafts_[customSlot][static_cast<std::size_t>(latest_[customSlot])].has_value();
    }

    // Only append or trim the last free bone. The other dense indices are
    // stable, including keys stored in the inactive walk while editing a jump.
    bool canTrimDesign() const {
        const auto& design = trial.controls.design;
        if (!design || design->bones.back().source != -1) return false;
        const auto last = static_cast<int>(design->bones.size()) - 1;
        if (design->grip == last) return false;
        for (std::size_t i = 0; i < edits.profile.rig.count; ++i) {
            const auto& m = edits.profile.rig.muscles[i];
            if (m.origin.joint == last || m.insertion.joint == last || m.guide.joint == last) return false;
        }
        const auto uses = [last](const Trial& t, af::DriveCondition c) {
            return c.point == static_cast<std::size_t>(last) ||
                   std::any_of(t.keys.begin(), t.keys.end(), [last](auto k) { return k.joint == last; });
        };
        if (uses(trial, edits.condition)) return false;
        for (const auto& draft : drafts_[customSlot])
            if (draft && uses(draft->settings, draft->condition)) return false;
        return true;
    }

    std::optional<Request> editDesign(af::RigDesign next) {
        const auto& current = trial.controls.design;
        if (busy_ || !current || !af::validRig(trial.controls.species, next)) return std::nullopt;
        const auto count = next.bones.size(), before = current->bones.size();
        if (count + 1 < before || (count < before && !canTrimDesign()) ||
            (count > before && (count != before + 1 || next.bones.back().source != -1))) return std::nullopt;
        for (std::size_t i = 0; i < std::min(count, before); ++i)
            if (next.bones[i].source != current->bones[i].source) return std::nullopt;

        // The prop centre is the only point appended after the skeleton.
        // Move its condition and monitor with it as the bone count changes.
        trial.controls.design = std::make_shared<const af::RigDesign>(std::move(next));
        if (edits.condition.point == before) edits.condition.point = count;
        const auto monitored = monitored_;
        auto request = revise(false, true);
        if (!request) return std::nullopt;
        if (monitored == before) monitored_ = count;
        else if (monitored == count && count < before) monitored_ = 1;
        for (auto& draft : drafts_[customSlot]) {
            if (!draft) continue;
            draft->settings.controls.design = trial.controls.design;
            if (draft->condition.point == before) draft->condition.point = count;
        }
        estimate.reset(edits, trial.controls.design);
        return request;
    }

    std::optional<Request> switchSlot(std::size_t rig, std::optional<af::Movement> motion = {}) {
        if (rig > customSlot || (motion && *motion > af::Movement::leap)) return std::nullopt;
        const bool sameRig = rig == trial.index();
        const auto next = motion.value_or(latest_.at(rig));
        if (opening_ || (sameRig && next == trial.physics.movement)) return std::nullopt;
        const auto& draft = slot(rig, next);
        if (draft) {
            trial = draft->settings;
            return revise(false, false, draft->condition);
        }
        if (!sameRig) {
            if (rig == customSlot) return std::nullopt;
            trial = {};
            trial.controls.species = static_cast<af::Species>(rig);
        }
        trial.physics.movement = next;
        trial.keys.clear();
        trial.changed = false;
        if (!walking()) {
            trial.speed = 1;
            trial.physics.gravity = 9.81;
        }
        return revise();
    }

    void toggleTravel() noexcept {
        if (opening_) return;
        accepted_.travel = trial.travel = !trial.travel;
        accepted_.changed = trial.changed = true;
    }

    void select(std::size_t index) {
        if (index >= edits.profile.rig.count || index == edits.selected) return;
        profiles_.at(trial.index()).selected = edits.selected = index;
        estimate.reset(edits, trial.controls.design);
    }
    bool unsavedProjects() const {
        if (trial.changed || unsavedProfiles()) return true;
        for (const auto& rig : drafts_)
            for (const auto& draft : rig)
                if (draft && draft->settings.changed) return true;
        return false;
    }
    bool unsavedProfiles() const {
        return std::any_of(profiles_.begin(), profiles_.end(), [](const auto& e) { return e.changed; });
    }
    void markSaved() { profiles_.at(trial.index()).changed = edits.changed = false; }

    bool saveProject(const std::filesystem::path& path) {
        if (!clip_ || busy_ || !af::saveProject(path, project())) return false;
        markSaved();
        accepted_.changed = trial.changed = false;
        return true;
    }

    bool accept(Result result) {
        if (!busy_ || result.revision != revision_) return false;
        busy_ = false;
        if (opening_) {
            auto pending = std::move(*opening_);
            opening_.reset();
            rejected_ = !result.clip;
            if (rejected_) return true;
            trial = std::move(pending.trial);
            edits = std::move(pending.edits);
            seek(0);
            authored = false;
            publishInputs(true);
        }
        if (retained_ && !result.clip) {
            rejected_ = true;
            restore();
            return true;
        }
        retained_.reset();
        clip_ = std::move(result.clip);
        return true;
    }

    const af::PhysicsClip* clip() const noexcept { return clip_.get(); }
    bool busy() const noexcept { return busy_; }
    int lastFrame() const noexcept { return af::steps * trial.cycles(); }
    double phase() const noexcept { return static_cast<double>(frame) / lastFrame(); }
    const af::PhysicsFrame* sample() const {
        return clip_ ? &clip_->frames.at(static_cast<std::size_t>(frame)) : nullptr;
    }
    bool walking() const { return trial.physics.movement == af::Movement::walk; }
    bool rejected() const noexcept { return rejected_; }
    const af::Pose& reference(int sampleIndex) const { return reference_.at(localFrame(sampleIndex)); }
    double duration() const {
        return clip_ ? clip_->duration : reference(0).duration * trial.cycles() / trial.speed;
    }
    double travel() const { return clip_ ? clip_->travel : reference(0).travel * trial.cycles(); }

    // Physical samples include forward travel. The target repeats its
    // treadmill pose, so it needs the opposite offset in world view.
    double trialOffset(int i) const { return trial.travel ? 0 : travel() * i / lastFrame(); }
    double targetOffset(int i) const { return trial.travel ? -travel() * i / lastFrame() : 0; }

    // A walk key is shared by every stride. The closing sample reads key
    // zero and edits in that view stay in the final stride.
    int poseStep() const noexcept { return frame % af::steps; }
    bool canEditPose() const noexcept { return walking() && clip_ && !busy_; }
    bool hasPoseKey() const {
        return keyEdit.find(trial.keys, poseStep()) != trial.keys.end();
    }
    bool selectPose(int joint, int step) {
        if (!canEditPose() || joint < 0 || static_cast<std::size_t>(joint) >= reference_.front().count ||
            step < 0 || step >= af::steps) return false;
        keyEdit.joint = joint;
        const auto cycle = std::min(frame / af::steps, trial.cycles() - 1);
        seek(step == poseStep() ? frame : cycle * af::steps + step);
        return true;
    }
    bool previewPose(af::Pose& out) const {
        if (!canEditPose() || !keyEdit.changed()) return false;
        auto keys = trial.keys;
        af::Take take;
        return keyEdit.modify(keys, poseStep(), false) && take.replace(trial.controls, keys) &&
               take.evaluate(double(poseStep()) / af::steps, out);
    }
    std::optional<Request> editPose(bool remove) {
        if (!canEditPose() || !keyEdit.modify(trial.keys, poseStep(), remove)) return std::nullopt;
        playing = false;
        auto request = revise(false, true);
        if (!request) refreshPose();
        return request;
    }

    std::size_t monitorPoint() const noexcept { return monitored_; }
    bool monitor(std::size_t point) noexcept {
        if (!validMonitor(point)) return false;
        monitored_ = point;
        return true;
    }
    bool canExportJoint() const noexcept {
        return clip_ && clip_->muscleOnly && !clip_->frames.empty() && validMonitor(monitored_);
    }
    struct Channels {
        std::array<double, 6> activation{}, tension{};
    };
    std::optional<Channels> monitoredChannels() const {
        if (!canExportJoint() || !frame) return std::nullopt;
        const auto& f = *sample();
        return Channels{f.activation.at(monitored_), f.tension.at(monitored_)};
    }

    int firstLimitFrame() const noexcept {
        if (!clip_ || clip_->frames.empty() || !clip_->muscleOnly) return 0;
        // Each exported sample ends an integral number of solver intervals.
        // Round up so a limit between samples is already visible when we seek.
        const auto first = clip_->frames.back().limitTick;
        const auto end = lastFrame();
        if (first <= 0 || first > clip_->ticks || end <= 0 || clip_->ticks % end) return 0;
        return 1 + (first - 1) / (clip_->ticks / end);
    }

    void seekFirstLimit() noexcept {
        if (const auto sampleIndex = firstLimitFrame()) {
            if (!monitor(clip_->frames.back().limit.point)) return;
            authored = false;
            seek(sampleIndex);
        }
    }

    void seek(int position) noexcept {
        playing = false;
        frame = std::clamp(position, 0, lastFrame());
        cursor_ = frame;
        refreshPose();
    }
    void scrub(double fraction) noexcept {
        if (std::isfinite(fraction))
            seek(static_cast<int>(std::round(lastFrame() * std::clamp(fraction, 0., 1.))));
    }
    void togglePlayback() noexcept {
        if (!playing) {
            if (frame == lastFrame()) seek(0);
            cursor_ = frame;
        }
        playing = !playing;
    }
    void advance(double elapsed, bool loop) {
        if (!playing || !std::isfinite(elapsed) || elapsed <= 0) return;
        const auto end = lastFrame();
        cursor_ += std::min(.1, elapsed) * end / duration();
        if (cursor_ >= end) {
            if (!loop) return seek(end);
            cursor_ = std::fmod(cursor_, static_cast<double>(end));
        }
        if (frame != static_cast<int>(cursor_)) {
            frame = static_cast<int>(cursor_);
            refreshPose();
        }
    }
};
} // namespace lab
