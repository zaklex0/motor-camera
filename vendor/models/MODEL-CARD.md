---
license: apache-2.0
library_name: litert
pipeline_tag: image-segmentation
tags:
- mediapipe
- litert
- tflite
- image-segmentation
- on-device
- android
- ios
- web
- python
- flutter
- selfie-segmentation
- person-segmentation
- fp16
---

# MediaPipe Selfie Segmenter (Square 256×256)

Ultra-lightweight portrait segmentation model (`selfie_segmenter.tflite`, 250 KB, FP16 weights, `256 x 256` square input) for background blur/replacement in video calls and mobile AR using the [MediaPipe Image Segmenter (`ImageSegmenter`)](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter) task.

<div style="border: 1px solid rgba(59, 130, 246, 0.28); background-color: rgba(59, 130, 246, 0.06); border-radius: 8px; padding: 12px 16px; margin: 16px 0;">
  <p style="margin: 0 0 6px 0;"><strong>Documentation:</strong> <a href="https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter">MediaPipe Image Segmenter Docs</a></p>
  <p style="margin: 0 0 6px 0;"><strong>Samples:</strong> <a href="https://github.com/google-ai-edge/mediapipe-samples/tree/main/examples/image_segmentation/android">Android</a> · <a href="https://github.com/google-ai-edge/mediapipe-samples/tree/main/examples/image_segmentation/ios">iOS</a> · <a href="https://colab.research.google.com/github/google-ai-edge/mediapipe-samples/blob/main/examples/image_segmentation/python/image_segmentation.ipynb">Python Colab</a> · <a href="https://github.com/google-ai-edge/mediapipe-samples-web/blob/main/src/tasks/image-segmenter.ts">Web</a> · <a href="https://github.com/google/flutter-mediapipe/tree/main/samples/vision/image_segmenter">Flutter</a></p>
  <p style="margin: 0;"><strong>Try live:</strong> <a href="https://google-ai-edge.github.io/mediapipe-samples-web/#/vision/image_segmenter">Web Demo</a></p>
</div>

MobileNetV3-like encoder-decoder network with skip connections outputting a `[1, 256, 256, 1]` person confidence mask (`0` = background, `1` = `selfie`) optimized for XNNPACK CPU and mobile GPU inference.

## Files

| File | Precision | Size | SHA-256 |
|---|---|---:|---|
| [`selfie_segmenter.tflite`](https://huggingface.co/litert-community/MediaPipe-ImageSegmenter-Selfie-Square/blob/main/selfie_segmenter.tflite) | `float16` | 249.5 KB (249,537 B) | `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b` |

### Companion Files in Repo Root

| File | Role | Size | SHA-256 |
|---|---|---:|---|
| [`Model Card MediaPipe Selfie Segmentation.pdf`](./Model%20Card%20MediaPipe%20Selfie%20Segmentation.pdf) | Upstream Google model card (PDF) | 2.29 MB (2,286,837 B) | `ef2e8d350891ba71699ac1e079658e697fc8d48c0f9253922990e907ecdade60` |

### Download

```bash
pip install -U huggingface_hub
hf download litert-community/MediaPipe-ImageSegmenter-Selfie-Square selfie_segmenter.tflite --local-dir .
```

## Inputs, Outputs, and Model Specifications

### `selfie_segmenter.tflite`

- Embedded `TFLITE_METADATA`: name `ImageSegmenter` · version `1` · author `MediaPipe` · packed associated files: `labels.txt`

| Direction | Tensor | Shape | Type | Notes |
|---|---|---|---|---|
| Input | `input_1` | `[1, 256, 256, 3]` | `float32` | image — Input image to be processed. — Normalization: `mean=[0.0], std=[255.0]` |
| Output | `activation_10` | `[1, 256, 256, 1]` | `float32` | segmentation_masks — Masks over the target objects with high accuracy. — Labels: `labels.txt` |

## Use with MediaPipe Tasks

### Python Quickstart

```bash
pip install -U mediapipe huggingface_hub
```

```python
import mediapipe as mp
from huggingface_hub import hf_hub_download

model_path = hf_hub_download(
    repo_id="litert-community/MediaPipe-ImageSegmenter-Selfie-Square",
    filename="selfie_segmenter.tflite",
)

BaseOptions = mp.tasks.BaseOptions
ImageSegmenter = mp.tasks.vision.ImageSegmenter
ImageSegmenterOptions = mp.tasks.vision.ImageSegmenterOptions
VisionRunningMode = mp.tasks.vision.RunningMode

options = ImageSegmenterOptions(
    base_options=BaseOptions(model_asset_path=model_path),
    running_mode=VisionRunningMode.IMAGE,
    output_category_mask=True,
    output_confidence_masks=True,
)

with ImageSegmenter.create_from_options(options) as runner:
    mp_image = mp.Image.create_from_file("input.jpg")
    result = runner.segment(mp_image)
    print("Confidence masks:", len(result.confidence_masks), "Category mask size:", result.category_mask.width)
```

### Cross-Platform Guides & Samples

- **Task overview & options:** [Image Segmenter documentation](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter)
- **Platform setup guides:** [Python](https://developers.google.com/edge/mediapipe/solutions/setup_python) · [Web / JavaScript](https://developers.google.com/edge/mediapipe/solutions/setup_web) · [Android (Kotlin / Java)](https://developers.google.com/edge/mediapipe/solutions/setup_android) · [iOS (Swift)](https://developers.google.com/edge/mediapipe/solutions/setup_ios) · [Flutter (Dart)](https://developers.google.com/edge/mediapipe/solutions/setup_flutter)
- **Runnable sample apps:** [Web Demo](https://google-ai-edge.github.io/mediapipe-samples-web/#/vision/image_segmenter) · [Web Source](https://github.com/google-ai-edge/mediapipe-samples-web/blob/main/src/tasks/image-segmenter.ts) · [Android](https://github.com/google-ai-edge/mediapipe-samples/tree/main/examples/image_segmentation/android) · [iOS](https://github.com/google-ai-edge/mediapipe-samples/tree/main/examples/image_segmentation/ios) · [Python Notebook](https://colab.research.google.com/github/google-ai-edge/mediapipe-samples/blob/main/examples/image_segmentation/python/image_segmentation.ipynb) · [Flutter](https://github.com/google/flutter-mediapipe/tree/main/samples/vision/image_segmenter)

## Latency Benchmarks

End-to-end MediaPipe Task pipeline average latency reported by the [Image Segmenter documentation](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter#benchmarks):

| Model Variant | Device | CPU Latency | GPU Latency |
|---|---|---:|---:|
| SelfieSegmenter (square) | Pixel 6 | 33.46 ms | 35.15 ms |

## Intended Use, Limitations, and Fairness

Summarized from the bundled [`Model Card MediaPipe Selfie Segmentation.pdf`](./Model%20Card%20MediaPipe%20Selfie%20Segmentation.pdf) (Google, May 6, 2021):

- **Intended applications:** Real-time human/background segmentation for augmented reality and video conferencing.
- **Out-of-scope uses:**
  - **Any form of surveillance or identity recognition is explicitly out of scope and not enabled by this technology.**
  - Human life-critical decisions, multiple people across widely different scales, or people > 4 meters (14 ft) from the camera.
- **Fairness evaluation (General 256×256 model, 1,594 images vs. 98.74% human inter-annotator IoU):**
  - **17 UN geographic subregions:** average IoU **96.48 ± 0.84%** (range 95.71%–97.59%; max region deviation 1.11%).
  - **Fitzpatrick skin tones 1–6:** average IoU **96.57%** (range 95.64%–96.74%).
  - **Perceived gender:** **96.25%** Female / **96.86%** Male.

## Provenance

Every model binary in this repository is byte-identical (unmodified FlatBuffer weights and embedded `TFLITE_METADATA` bytes) to the official artifact served by Google from `storage.googleapis.com/mediapipe-models`.

| Repo File | Upstream URL | GCS Generation | Upstream `Last-Modified` | Pinned Bucket Version |
|---|---|---|---|---|
| `selfie_segmenter.tflite` | [`selfie_segmenter.tflite`](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite) | `1683436453600523` | Sun, 07 May 2023 05:14:13 GMT | `/1/` |

## License and Citation

- License: `apache-2.0` — Stated as Apache License, Version 2.0 in the bundled upstream Google model-card PDF.
