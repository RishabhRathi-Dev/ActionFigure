#pragma once

#include <af/model.hpp>

#include <iosfwd>
#include <optional>
#include <span>
#include <string_view>

namespace af::worker {

inline constexpr std::size_t maxArguments = 11;
inline constexpr unsigned maxIntervals = 600;
inline constexpr std::size_t maxLine = 512;

struct Request {
    Controls controls{};
    unsigned intervals{60}; // zero selects a single pose at controls.phase
    bool travel{};
};

// The result owns its parameters. No input views survive parsing.
[[nodiscard]] std::optional<Request> parse(std::span<const std::string_view> args) noexcept;

// Streams one joint per row, with both endpoints of a cycle included.
// The recipient must discard a partial bake on failure.
[[nodiscard]] bool writeCsv(std::ostream& output, const Request& request);

// Serve bounded, revision-tagged lines until EOF. Rejected requests receive
// error records. A broken input/output channel fails the entire session.
[[nodiscard]] bool serve(std::istream& input, std::ostream& output);

} // namespace af::worker
