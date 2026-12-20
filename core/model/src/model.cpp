#include <af/model.hpp>

namespace af {
bool valid(const Controls& c) noexcept {
    // Positive range comparisons also reject NaNs.
    return c.species <= Species::elephant &&
           c.phase >= 0 && c.phase <= 1 &&
           c.stride >= 0.5 && c.stride <= 1.2 &&
           c.lift >= 0.5 && c.lift <= 1.5 &&
           c.action >= 0 && c.action <= 1 &&
           (!c.design || validRig(c.species, *c.design));
}
} // namespace af
