#include <af/physics.hpp>

namespace af {
bool valid(const PhysicsSettings& s) noexcept {
    return s.friction >= 0 && s.friction <= 2 &&
           s.loadScale >= .1 && s.loadScale <= 5 &&
           s.strength >= 0 && s.strength <= 2 &&
           s.gravity >= 0 && s.gravity <= 30 &&
           s.movement <= Movement::leap && !(s.muscleOnly && s.assisted) &&
           s.capacity >= 0 && s.capacity <= 2 &&
           (!s.launch || (s.movement != Movement::walk && s.launch->time > 0 &&
                          s.launch->time <= 30 && finite(s.launch->momentum) &&
                          dot(s.launch->momentum, s.launch->momentum) <= 1e14)) &&
           finite(s.push) && dot(s.push,s.push) <= 1e10;
}
} // namespace af
