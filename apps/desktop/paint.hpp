#pragma once

#ifndef NOMINMAX
#define NOMINMAX
#endif
#ifndef UNICODE
#define UNICODE
#endif
#include <windows.h>
#include <windowsx.h>
#include <gdiplus.h>
#include <commdlg.h>

#include <algorithm>
#include <cmath>
#include <initializer_list>
#include <stdexcept>
#include <string>
#include <string_view>

namespace lab {
namespace gd = Gdiplus;
using RGB32 = gd::ARGB;
using Point = gd::PointF;
using Box = gd::RectF;

constexpr RGB32 base = 0xff13151d, panel = 0xff1a1c25, tile = 0xff242735, rule = 0xff333645;
constexpr RGB32 ink = 0xfff0f1fa, soft = 0xffb6b9cc, muted = 0xff9095ac;
constexpr RGB32 lilac = 0xffb79cff, mint = 0xff63e1cb, apricot = 0xffffac77, gold = 0xfff4cb70;
constexpr RGB32 focus = 0xff372f50;

inline std::wstring wide(std::string_view utf8) {
    if (utf8.empty() || utf8.size() > INT_MAX) return {};
    const int size = static_cast<int>(utf8.size());
    const int count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), size, nullptr, 0);
    std::wstring text(count, L'\0');
    if (!count ||
        MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), size, text.data(), count) != count)
        return {};
    return text;
}

inline Point times(Point p, float n) {
    return {p.X * n, p.Y * n};
}
inline float norm(Point p) {
    return std::hypot(p.X, p.Y);
}
inline Point center(Box b) {
    return {b.X + b.Width * .5f, b.Y + b.Height * .5f};
}
inline Box circle(Point p, float r) {
    return {p.X - r, p.Y - r, r * 2, r * 2};
}

class DrawingRuntime final {
    ULONG_PTR token_{};

  public:
    DrawingRuntime() {
        gd::GdiplusStartupInput config;
        if (gd::GdiplusStartup(&token_, &config, nullptr) != gd::Ok)
            throw std::runtime_error("Unable to initialize GDI+");
    }
    DrawingRuntime(const DrawingRuntime&) = delete;
    DrawingRuntime& operator=(const DrawingRuntime&) = delete;
    ~DrawingRuntime() { gd::GdiplusShutdown(token_); }
};

class Paint final {
    gd::Graphics& surface_;
    gd::FontFamily fonts_{L"Segoe UI"};
    bool complete_{true};

  public:
    explicit Paint(gd::Graphics& g, float scale) : surface_(g) {
        g.SetPageUnit(gd::UnitPixel);
        g.ScaleTransform(scale, scale);
        g.SetSmoothingMode(gd::SmoothingModeAntiAlias);
        g.SetTextRenderingHint(gd::TextRenderingHintAntiAliasGridFit);
    }

    void clip(Box b) { surface_.SetClip(b); }
    void unclip() { surface_.ResetClip(); }
    void block(Box b, RGB32 tint) {
        gd::SolidBrush brush(tint);
        surface_.FillRectangle(&brush, b);
    }
    void gradient(Box b, RGB32 top, RGB32 bottom) {
        gd::LinearGradientBrush brush(b, top, bottom, gd::LinearGradientModeVertical);
        surface_.FillRectangle(&brush, b);
    }
    void card(Box b, RGB32 tint, float radius = 6, RGB32 edge = 0) {
        const float d = std::min({2 * radius, b.Width, b.Height});
        if (d < 1) return;
        gd::GraphicsPath path;
        path.AddArc(b.X, b.Y, d, d, 180.f, 90.f);
        path.AddArc(b.GetRight() - d, b.Y, d, d, 270.f, 90.f);
        path.AddArc(b.GetRight() - d, b.GetBottom() - d, d, d, 0.f, 90.f);
        path.AddArc(b.X, b.GetBottom() - d, d, d, 90.f, 90.f);
        path.CloseFigure();
        gd::SolidBrush brush(tint);
        surface_.FillPath(&brush, &path);
        if (edge) {
            gd::Pen pen(edge);
            surface_.DrawPath(&pen, &path);
        }
    }
    void line(Point a, Point b, RGB32 color, float width = 1) {
        gd::Pen pen(color, width);
        pen.SetLineCap(gd::LineCapRound, gd::LineCapRound, gd::DashCapRound);
        surface_.DrawLine(&pen, a, b);
    }
    void oval(Box b, RGB32 color) {
        gd::SolidBrush brush(color);
        surface_.FillEllipse(&brush, b);
    }
    void ring(Box b, RGB32 color, float width = 1) {
        gd::Pen pen(color, width);
        surface_.DrawEllipse(&pen, b);
    }
    void ball(Point p, float radius, RGB32 light, RGB32 dark) {
        const auto bounds = circle(p, radius);
        gd::LinearGradientBrush brush(bounds, light, dark, gd::LinearGradientModeForwardDiagonal);
        surface_.FillEllipse(&brush, bounds);
    }
    void polygon(std::initializer_list<Point> points, RGB32 tint) {
        gd::SolidBrush brush(tint);
        surface_.FillPolygon(&brush, points.begin(), static_cast<int>(points.size()));
    }
    void label(std::wstring_view text, Box b, float size = 13, RGB32 color = ink, bool bold = false,
               gd::StringAlignment align = gd::StringAlignmentNear) {
        if (text.empty() || b.Width <= 0 || b.Height <= 0) return;
        gd::Font font(&fonts_, size, bold ? gd::FontStyleBold : gd::FontStyleRegular, gd::UnitPixel);
        gd::SolidBrush brush(color);
        gd::StringFormat format;
        format.SetFormatFlags(gd::StringFormatFlagsNoWrap);
        format.SetAlignment(align);
        format.SetLineAlignment(gd::StringAlignmentCenter);
        format.SetTrimming(gd::StringTrimmingEllipsisCharacter);
        surface_.DrawString(text.data(), static_cast<int>(text.size()), &font, b, &format, &brush);
    }
    void centered(std::wstring_view text, Box b, float size = 13, RGB32 color = ink, bool bold = false) {
        label(text, b, size, color, bold, gd::StringAlignmentCenter);
    }
    void right(std::wstring_view text, Box b, float size = 13, RGB32 color = ink, bool bold = false) {
        label(text, b, size, color, bold, gd::StringAlignmentFar);
    }
    // Instructions must wrap, never silently truncate to a single label.
    void paragraph(std::wstring_view text, Box b, float size, RGB32 color) {
        gd::SolidBrush brush(color);
        gd::Font font(&fonts_, size, gd::FontStyleRegular, gd::UnitPixel);
        gd::StringFormat format;
        format.SetFormatFlags(gd::StringFormatFlagsLineLimit);
        gd::RectF bounds;
        int fitted = 0;
        const auto count = static_cast<int>(text.size());
        if (surface_.MeasureString(text.data(), count, &font, b, &format, &bounds, &fitted) != gd::Ok ||
            fitted != count)
            complete_ = false;
        surface_.DrawString(text.data(), count, &font, b, &format, &brush);
    }
    bool paragraphsFit() const noexcept { return complete_; }
};
} // namespace lab
