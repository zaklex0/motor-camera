# Third-party components

Kadr includes Softcam v1.8.1 by tshino under the MIT license. Its original license is included in native/softcam/LICENSE and in the installed application's resources/licenses directory. See native/NOTICE.md for Kadr modifications. Microsoft DirectShow base classes retain their original source notices.

Electron and its embedded Chromium/Node.js components are distributed with their accompanying LICENSE and LICENSES.chromium.html files. Runtime JavaScript dependencies retain their license files in the packaged node_modules directory.

The original Softcam source is available at https://github.com/tshino/softcam/tree/v1.8.1.

## MediaPipe

Motor includes unmodified @mediapipe/tasks-vision 1.3.0 and the Selfie Segmenter (square, float16) model under Apache-2.0. Library LICENSE and NOTICE are in vendor/vision/. Model license, source provenance and model card are in vendor/models/. Exact SHA-256 checksums and the pinned model URL are in vendor/ASSETS.json. These assets run locally, without fetching model files at runtime.
