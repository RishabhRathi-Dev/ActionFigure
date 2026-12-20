#pragma once

#include <af/csv.hpp>
#include <af/jump.hpp>

#include <algorithm>
#include <array>
#include <condition_variable>
#include <cstdint>
#include <memory>
#include <mutex>
#include <optional>
#include <stdexcept>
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

struct Trial {
    af::Controls controls;
    af::PhysicsSettings physics;
    double speed{1};
    double tensionScale{1};
    double kick{}; // change in lateral momentum divided by total mass (m/s)
    std::size_t index() const { return static_cast<std::size_t>(controls.species); }
    const Preset& preset() const { return presets.at(index()); }
};

struct Request {
    std::uint64_t revision{};
    Trial trial;
};

struct Result {
    std::uint64_t revision{};
    std::unique_ptr<af::PhysicsClip> clip;
};

// Keep solver inputs private. Neither trial execution nor the worker has
// access to the editor state, window handle, or a previously published take.
inline Result runTrial(Request request) noexcept {
    auto& t = request.trial;
    if (t.physics.muscleOnly) {
        t.physics.capacity = t.tensionScale;
        t.physics.strength = 1;
    }
    try {
        if (t.kick != 0) {
            af::Take take;
            af::Pose initial;
            af::BodyModel model;
            const bool valid = t.physics.movement == af::Movement::walk
                                   ? take.replace(t.controls, {}) && take.evaluate(0, initial)
                                   : af::jumpTarget(t.controls, t.physics, initial);
            if (!valid || !af::compileBody(t.controls.species, initial, t.physics.loadScale, model))
                return {request.revision, nullptr};
            t.physics.push = {0, model.totalMass * t.kick, 0};
        }
        auto clip = std::make_unique<af::PhysicsClip>();
        if (af::simulate(t.controls, t.physics, *clip, {}, t.speed) && clip->frames.size() == af::steps + 1) {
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
            const Request request = *queued_;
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
            queued_ = next;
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
    bool rejected_{};
    std::vector<af::Pose> reference_, staged_;
    std::unique_ptr<const af::PhysicsClip> clip_;
    bool busy_{};

    // Stage all 121 target poses before changing the visible take. This avoids
    // throwing from WM_PAINT if a proposed edit makes a pose unreachable.
    bool buildReference() {
        af::Take take;
        if (walking() && !take.replace(trial.controls, {})) return false;
        staged_.resize(af::steps + 1);
        for (int i = 0; i <= af::steps; ++i) {
            auto& pose = staged_[i];
            auto control = trial.controls;
            control.phase = double(i) / af::steps;
            if (walking()) {
                if (!take.evaluate(control.phase, pose)) return false;
            } else {
                if (!af::jumpTarget(control, trial.physics, pose)) return false;
                for (std::size_t j = 0; j < pose.count; ++j)
                    pose.joints[j].position.x -= control.phase * pose.travel;
            }
        }
        return true;
    }

  public:
    Trial trial;
    int frame{6};
    bool authored{};
    bool ghost{true};
    bool forces{true};
    bool playing{};

    std::optional<Request> revise() {
        trial.controls.phase = 0;
        rejected_ = !buildReference();
        if (rejected_) {
            if (reference_.empty()) throw std::runtime_error("Default rig unavailable");
            trial = accepted_;
            return std::nullopt;
        }
        staged_.swap(reference_);
        accepted_ = trial;
        clip_.reset();
        busy_ = true;
        return Request{++revision_, trial};
    }

    bool accept(Result result) {
        if (!busy_ || result.revision != revision_) return false;
        clip_ = std::move(result.clip);
        busy_ = false;
        return true;
    }

    const af::PhysicsClip* clip() const noexcept { return clip_.get(); }
    bool busy() const noexcept { return busy_; }
    double phase() const noexcept { return static_cast<double>(frame) / af::steps; }
    const af::PhysicsFrame* sample() const {
        return clip_ ? &clip_->frames.at(static_cast<std::size_t>(frame)) : nullptr;
    }
    bool walking() const { return trial.physics.movement == af::Movement::walk; }
    bool rejected() const noexcept { return rejected_; }
    const af::Pose& reference(int sampleIndex) const { return reference_.at(sampleIndex); }
    double duration() const { return clip_ ? clip_->duration : reference(0).duration / trial.speed; }
};
} // namespace lab
