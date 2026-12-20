#include <af/physics.hpp>

namespace af {
bool valid(const PhysicsSettings& s) noexcept {
    const auto& c = s.condition;
    if (c.point >= max_points || c.channel < -1 || c.channel >= 6 ||
        !(c.scale >= 0 && c.scale <= 1 && c.responseMs >= 1 && c.responseMs <= 50) ||
        (c.point == 0 && (c.channel != -1 || c.scale != 1)) ||
        (!s.muscleOnly && (c.point != 0 || c.responseMs != 2 || s.capacity != 1))) return false;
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
