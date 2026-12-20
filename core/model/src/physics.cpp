#include <af/physics.hpp>

namespace af {
bool valid(const PhysicsSettings& s) noexcept {
    return s.friction >= 0 && s.friction <= 2 &&
           s.loadScale >= .1 && s.loadScale <= 5 &&
           s.strength >= 0 && s.strength <= 2 &&
           s.gravity >= 0 && s.gravity <= 30 &&
           s.movement <= Movement::leap &&
           finite(s.push) && dot(s.push,s.push) <= 1e10;
}
} // namespace af
