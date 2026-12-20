#pragma once

#include "dashboard.hpp"

#include <charconv>
#include <filesystem>
#include <optional>

namespace lab {

// Modal Win32 controls keep normal text selection, clipboard, keyboard and
// IME behavior. The dialog owns its children, the caller owns the buffers.
class TextPrompt final {
    const std::wstring& caption_;
    const std::wstring& initial_;
    std::array<wchar_t, 65> result_{};

    static INT_PTR CALLBACK dispatch(HWND dialog, UINT message, WPARAM key, LPARAM data) noexcept {
        if (message == WM_INITDIALOG) {
            const auto self = reinterpret_cast<TextPrompt*>(data);
            SetWindowLongPtrW(dialog, DWLP_USER, data);
            SetWindowTextW(dialog, self->caption_.c_str());
            auto control = [&](const wchar_t* type, const wchar_t* label, int id, RECT area, DWORD flags) {
                MapDialogRect(dialog, &area);
                const auto hwnd =
                    CreateWindowExW(0, type, label, WS_CHILD | WS_VISIBLE | WS_TABSTOP | flags, area.left,
                                    area.top, area.right - area.left, area.bottom - area.top, dialog,
                                    reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), nullptr, nullptr);
                if (hwnd)
                    SendMessageW(hwnd, WM_SETFONT, reinterpret_cast<WPARAM>(GetStockObject(DEFAULT_GUI_FONT)),
                                 TRUE);
                return hwnd;
            };
            const auto box =
                control(L"EDIT", self->initial_.c_str(), 10, {8, 8, 240, 24}, WS_BORDER | ES_AUTOHSCROLL);
            if (!box || !control(L"BUTTON", L"Apply", IDOK, {129, 32, 181, 48}, BS_DEFPUSHBUTTON) ||
                !control(L"BUTTON", L"Cancel", IDCANCEL, {188, 32, 240, 48}, BS_PUSHBUTTON)) {
                EndDialog(dialog, IDCANCEL);
                return TRUE;
            }
            SendMessageW(box, EM_SETLIMITTEXT, self->result_.size() - 1, 0);
            SendMessageW(box, EM_SETSEL, 0, -1);
            SetFocus(box);
            return FALSE;
        }
        if (message == WM_COMMAND && LOWORD(key) == IDOK) {
            const auto self = reinterpret_cast<TextPrompt*>(GetWindowLongPtrW(dialog, DWLP_USER));
            if (self)
                GetDlgItemTextW(dialog, 10, self->result_.data(), static_cast<int>(self->result_.size()));
            EndDialog(dialog, IDOK);
            return TRUE;
        }
        if (message == WM_COMMAND && LOWORD(key) == IDCANCEL) {
            EndDialog(dialog, IDCANCEL);
            return TRUE;
        }
        return FALSE;
    }
    TextPrompt(const std::wstring& caption, const std::wstring& initial)
        : caption_(caption), initial_(initial) {}

  public:
    static std::optional<std::string> ask(HWND parent, const std::wstring& caption,
                                          const std::wstring& initial) {
        TextPrompt prompt(caption, initial);
        // A standard dialog template ends with three empty strings for
        // menu, window class and title. Controls are created on WM_INITDIALOG.
        struct alignas(DWORD) Template {
            DLGTEMPLATE info;
            WORD blank[3]{};
        } layout{{WS_POPUP | WS_CAPTION | WS_SYSMENU | DS_MODALFRAME | DS_CENTER, 0, 0, 0, 0, 248, 56}};
        if (DialogBoxIndirectParamW(GetModuleHandleW(nullptr), &layout.info, parent, dispatch,
                                    reinterpret_cast<LPARAM>(&prompt)) != IDOK)
            return std::nullopt;
        std::array<char, 193> utf8{};
        if (!WideCharToMultiByte(CP_UTF8, WC_ERR_INVALID_CHARS, prompt.result_.data(), -1, utf8.data(),
                                 static_cast<int>(utf8.size()), nullptr, nullptr))
            return std::string{};
        const std::string text(utf8.data());
        const auto start = text.find_first_not_of(' ');
        if (start == std::string::npos) return std::string{};
        return text.substr(start, text.find_last_not_of(' ') - start + 1);
    }
};

inline std::optional<double> numberInput(HWND parent, const Hit& hit, double current) {
    const auto caption = hit.action == Action::keyStep ? L"Whole step  ·  0 to 119"
        : std::format(L"Value  ·  {:g} to {:g}", hit.low * hit.units, hit.high * hit.units);
    const auto value = TextPrompt::ask(parent, caption, std::format(L"{:.14g}", current * hit.units));
    if (!value) return std::nullopt;
    double result{};
    const auto end = value->data() + value->size();
    const auto parsed = std::from_chars(value->data(), end, result);
    if (parsed.ec == std::errc{} && parsed.ptr == end && result >= hit.low * hit.units &&
        result <= hit.high * hit.units && (hit.action != Action::keyStep || result == std::round(result)))
        return result / hit.units;
    MessageBoxW(parent, L"Enter a number within the displayed range.", caption.c_str(), MB_ICONWARNING);
    return std::nullopt;
}

inline std::optional<std::size_t> choose(HWND parent, const std::vector<std::wstring>& options,
                                         std::size_t selected) {
    struct Menu {
        HMENU handle{CreatePopupMenu()};
        ~Menu() {
            if (handle) DestroyMenu(handle);
        }
    } menu;
    if (!menu.handle) return std::nullopt;
    for (std::size_t i = 0; i < options.size(); ++i) {
        std::wstring label;
        for (auto c : options[i]) {
            if (c == L'&') label.push_back(c);
            label.push_back(c);
        }
        const auto flags = MF_STRING | (i == selected ? MF_CHECKED : MF_UNCHECKED);
        if (!AppendMenuW(menu.handle, flags, i + 1, label.c_str())) return std::nullopt;
    }
    POINT cursor{};
    GetCursorPos(&cursor);
    const auto id =
        TrackPopupMenu(menu.handle, TPM_RETURNCMD | TPM_NONOTIFY, cursor.x, cursor.y, 0, parent, nullptr);
    if (id <= 0 || static_cast<std::size_t>(id) > options.size()) return std::nullopt;
    return static_cast<std::size_t>(id - 1);
}

enum class Document { profile, project };

inline std::optional<std::filesystem::path> documentPath(HWND parent, bool save, const Preset& preset,
                                                         Document kind) {
    std::array<wchar_t, MAX_PATH> name{};
    const bool full = kind == Document::project;
    const auto suggestion = std::format(L"{}-{}.af.json", preset.filename, full ? L"trial" : L"muscles");
    if (save && suggestion.size() < name.size())
        std::copy(suggestion.begin(), suggestion.end(), name.begin());
    OPENFILENAMEW picker{};
    picker.lStructSize = sizeof picker;
    picker.hwndOwner = parent;
    picker.lpstrTitle = full ? (save ? L"Save physical project" : L"Open Studio project or recording")
                               : (save ? L"Save muscle profile only" : L"Load muscle profile for this rig");
    picker.lpstrFilter = full && !save
        ? L"Projects and recordings (*.json, *.af)\0*.json;*.af\0Video motions (*.afmotion.json)\0*.afmotion.json\0"
        : L"ActionFigure (*.json, *.af)\0*.json;*.af\0";
    picker.lpstrFile = name.data();
    picker.nMaxFile = static_cast<DWORD>(name.size());
    picker.lpstrDefExt = L"json";
    picker.Flags = OFN_NOCHANGEDIR | OFN_PATHMUSTEXIST | (save ? OFN_OVERWRITEPROMPT : OFN_FILEMUSTEXIST);
    if (save ? GetSaveFileNameW(&picker) : GetOpenFileNameW(&picker))
        return std::filesystem::path(name.data());
    if (CommDlgExtendedError())
        MessageBoxW(parent, L"Unable to use this file name. Try a shorter path.", picker.lpstrTitle,
                    MB_ICONERROR);
    return std::nullopt;
}
} // namespace lab
