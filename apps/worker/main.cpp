#include <af/worker.hpp>

#include <exception>
#include <iostream>

int main() try {
    std::ios::sync_with_stdio(false);
    std::cin.tie(nullptr);
    return af::worker::serve(std::cin, std::cout) ? 0 : 1;
} catch (const std::exception& error) {
    std::cerr << "Worker failed: " << error.what() << '\n';
    return 1;
}
