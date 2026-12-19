#pragma once

#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>
#include <af/math.hpp>

namespace af {
enum class Species : std::uint8_t { human, dinosaur, crocodile, cheetah, giraffe, elephant };
enum class Prop : std::uint8_t { none, sword, stone, fish, grass, tree };

struct Controls {
    Species species{};
    double phase{}; // cycles [0,1], 1 wraps to 0
    double stride{1}; // [0.5,1.2]
    double lift{1}; // [0.5,1.5]
    double action{1}; // [0,1] where 0 is a plain carry
    bool acting{}; // include prop
};

inline constexpr std::size_t max_joints = 80;
struct Joint {
    std::string_view name; // unique literal, UTF-8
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
};
bool valid(const Controls& controls) noexcept;
} // namespace af
