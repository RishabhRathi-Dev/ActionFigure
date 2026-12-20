#pragma once

#include <array>
#include <string_view>

namespace af {

struct ExperimentSample {
    double a{}, b{}, c{};
};
using ExperimentTrace = std::array<ExperimentSample, 121>;

// Order is shared with the studio bridge. Numeric values and channel names
// include the unit convention of the UI and the CSV.
struct ExperimentInfo {
    std::string_view name, input;
    double low, high, seconds;
    std::string_view channels;
};

inline constexpr std::array experimentInfo{
    ExperimentInfo{"catch", "left_gap_mm", 0, 5, 1.0 / 240,
                   "left_impulse_Ns,right_impulse_Ns,spin_rad_s"},
    ExperimentInfo{"door", "retained_percent", 0, 100, 2.5, "first_N,second_N,requested_N"},
    ExperimentInfo{"reach", "payload_kg", 0, 3, 1.5, "shoulder_Nm,limit_Nm,elbow_Nm"},
    ExperimentInfo{"strap", "peak_extension_mm", 10, 60, 1, "tension_N,permanent_mm,extension_mm"},
    ExperimentInfo{"cape", "wind_m_s", 0, 10, 1, "angle_deg,air_x_N,rate_rad_s"},
};

// Samples span both endpoints. Instantaneous events are visible on their
// post-event side. Failure leaves the previous complete trace untouched.
[[nodiscard]] bool experiment(int kind, double value, ExperimentTrace& out) noexcept;

} // namespace af
