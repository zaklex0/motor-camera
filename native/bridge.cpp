#define WIN32_LEAN_AND_MEAN
#include <windows.h>
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <vector>
#include <fcntl.h>
#include <io.h>

int wmain(int argc, wchar_t** argv) {
    if (argc != 5) return 2;
    const int width = _wtoi(argv[2]), height = _wtoi(argv[3]), fps = _wtoi(argv[4]);
    if ((width != 1280 && width != 1920 && width != 3840) ||
        height != width * 9 / 16 || (fps != 30 && fps != 60)) return 3;
    HMODULE library = LoadLibraryW(argv[1]);
    if (!library) { std::fprintf(stderr, "Cannot load camera DLL: %lu\n", GetLastError()); return 4; }
    auto create = reinterpret_cast<void* (__cdecl*)(int, int, float)>(GetProcAddress(library, "scCreateCamera"));
    auto send = reinterpret_cast<void (__cdecl*)(void*, const void*)>(GetProcAddress(library, "scSendFrame"));
    auto destroy = reinterpret_cast<void (__cdecl*)(void*)>(GetProcAddress(library, "scDeleteCamera"));
    if (!create || !send || !destroy) { FreeLibrary(library); return 5; }
    void* camera = nullptr;
    // A receiver may still be releasing the previous sender's shared mapping.
    for (int attempt = 0; attempt < 30 && !camera; ++attempt) {
        if (attempt) Sleep(50);
        camera = create(width, height, static_cast<float>(fps));
    }
    if (!camera) { std::fprintf(stderr, "Camera is already active or cannot allocate buffers\n"); FreeLibrary(library); return 6; }
    _setmode(_fileno(stdin), _O_BINARY);
    std::setvbuf(stdout, nullptr, _IONBF, 0);
    std::vector<uint8_t> rgba(static_cast<size_t>(width) * height * 4);
    std::vector<uint8_t> bgr(static_cast<size_t>(width) * height * 3);
    std::puts("READY");
    while (true) {
        size_t received = 0;
        while (received < rgba.size()) {
            const size_t count = std::fread(rgba.data() + received, 1, rgba.size() - received, stdin);
            if (!count) break;
            received += count;
        }
        if (received != rgba.size()) break;
        for (size_t pixel = 0; pixel < static_cast<size_t>(width) * height; ++pixel) {
            bgr[pixel * 3] = rgba[pixel * 4 + 2];
            bgr[pixel * 3 + 1] = rgba[pixel * 4 + 1];
            bgr[pixel * 3 + 2] = rgba[pixel * 4];
        }
        send(camera, bgr.data());
        std::puts("FRAME");
    }
    destroy(camera);
    FreeLibrary(library);
    return 0;
}
