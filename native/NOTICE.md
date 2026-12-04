# Kadr Camera

The virtual camera uses Softcam v1.8.1 by tshino, commit afb424c2415b04da627fa1a7b4706575c2ba3010, under the MIT license.

Upstream source — https://github.com/tshino/softcam/tree/v1.8.1

The vendored source and original license are included in softcam/. Microsoft's DirectShow base classes retain their original notices.

Kadr changes the COM CLSID to 6D497C13-AE56-4E6D-9245-9BA2834CF611, the display name to Kadr Camera and the shared memory and mutex names to Kadr Camera. This isolates it from the original Softcam device. Stream capability intervals allow one 100 ns tick of rounding tolerance. The build uses a static C++ runtime. Camera frame conversion and the stdin bridge are implemented in bridge.cpp.
