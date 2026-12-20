#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <memory>
#include <string>
#include <string_view>
#include <vector>
#include <af/math.hpp>

namespace af {
enum class Species : std::uint8_t { human, dinosaur, crocodile, cheetah, giraffe, elephant };
enum class Prop : std::uint8_t { none, sword, stone, fish, grass, tree };

// A source maps a named bone to a joint of the movement template. A free
// bone has source -1 and a parent-relative rest offset (forward, left, up).
// Dimensions are metres before the overall size multiplier. Point masses
// are specified independently and never derived from display geometry.
struct RigBone {
    std::string name;
    int parent{-1};
    int source{-1};
    Vec3 offset{};
    double radius{};
    double mass{};
    double scale{1}; // length multiplier for optional driven branches
};
struct RigDesign {
    std::string name;
    std::vector<RigBone> bones;
    int grip{-1};
    double size{1};
};
// Publish an immutable snapshot. Edits must construct a fresh snapshot so
// existing poses can keep views into the original names without allocation.
using RigPtr = std::shared_ptr<const RigDesign>;

[[nodiscard]] bool requiredSource(Species species, int source) noexcept;
[[nodiscard]] bool refittedSource(Species species, int source) noexcept;
[[nodiscard]] bool validRig(Species species, const RigDesign& design) noexcept;

struct Controls {
    Species species{};
    double phase{}; // cycles [0,1], 1 wraps to 0
    double stride{1}; // [0.5,1.2]
    double lift{1}; // [0.5,1.5]
    double action{1}; // [0,1] where 0 is a plain carry
    bool acting{}; // include prop
    RigPtr design{}; // absent for built-in templates
};

inline constexpr std::size_t max_joints = 80;
struct Joint {
    std::string_view name; // template literal or owned by Pose::design, UTF-8
    int parent{-1};
    Vec3 position{}; // metres in root-relative treadmill frame
    double radius{}; // proxy radius of incoming bone
    bool foot{}; // ground contact marker
    bool planted{};
};
struct Attachment {
    Prop kind{};
    int joint{-1}; // grip origin at this joint
    Vec3 axis{}; // unit direction, grip toward prop tip
    double length{};
};
struct Pose {
    std::array<Joint,max_joints> joints{};
    std::size_t count{};
    Attachment prop{};
    double travel{}; // metres per cycle
    double duration{}; // seconds per cycle
    RigPtr design{};
};
bool valid(const Controls& controls) noexcept;
} // namespace af
