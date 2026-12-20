#include <af/math.hpp>
#include <af/motion_math.hpp>

#include <algorithm>
#include <cfenv>
#include <cmath>
#include <iostream>
#include <limits>
#include <numbers>
#include <stdexcept>

namespace {
using namespace af::motion_math;
constexpr auto eps = std::numeric_limits<double>::epsilon();

void require(bool pass, const char* message) {
    if (!pass) throw std::runtime_error(message);
}

void rotation(double x) {
    const double s = sine(x), c = cosine(x);
    require(std::abs(s - std::sin(x)) <= 2 * eps, "sine accuracy");
    require(std::abs(c - std::cos(x)) <= 2 * eps, "cosine accuracy");
    require(std::abs(s*s + c*c - 1) <= 3 * eps, "rotation changes length");
}

void activation(double x) {
    const double y = response(x);
    const double expected = -std::expm1(-x);
    require(y >= 0 && y <= 1, "response outside [0,1]");
    require(std::abs(y - expected) <= 6 * eps * expected, "response accuracy");
    const double half = response(x * .5);
    require(std::abs(y - half * (2 - half)) <= 6 * eps, "activation subdivision");
}
} // namespace

int main() try {
    for (int i = -65536; i <= 65536; ++i) rotation(i / 256.);
    // Boundaries of range reduction, quadrants, and near-zero crossings.
    for (int i = -325; i <= 325; ++i) {
        const double x = i * std::numbers::pi / 4;
        rotation(x);
        rotation(std::nextafter(x, -256.));
        rotation(std::nextafter(x, 256.));
    }
    for (int i = 0; i <= 65536; ++i) activation(i / 1024.);
    for (int i = -1022; i <= 5; ++i) activation(std::ldexp(1., i));
    require(response(0) == 0 && response(38) == 1, "response endpoints");
    const double inf = std::numeric_limits<double>::infinity();
    require(std::isnan(sine(inf)) && std::isnan(cosine(-257)) && std::isnan(response(-.1)),
            "invalid signal accepted");
    require(af::length({}) == 0 && af::length({3, 4, 0}) == 5, "normal length");
    for (double x : {1e-280, 1e280}) {
        std::feclearexcept(FE_ALL_EXCEPT);
        const double scaled = af::length({x, x, x}) / x;
        require(std::fetestexcept(FE_OVERFLOW | FE_UNDERFLOW) == 0, "unsafe square");
        require(std::abs(scaled - std::sqrt(3.)) <= 3 * eps, "extreme vector length");
    }
    std::cout << "Motion rotations, activation and vector lengths passed\n";
} catch (const std::exception& e) {
    std::cerr << e.what() << '\n';
    return 1;
}
