"""Gradio demo that calls the FastAPI service.

INSPECTOR_API_URL=http://localhost:8000 python demo/app.py
"""

import io
import os

import gradio as gr
import httpx
from PIL import Image, ImageDraw

API_URL = os.getenv("INSPECTOR_API_URL", "http://localhost:8000")
MODES = ["hybrid", "vlm_fewshot", "vlm_only", "patchcore_only"]


def run(image: Image.Image, category: str, mode: str):
    if image is None:
        raise gr.Error("Upload an image first.")
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    response = httpx.post(
        f"{API_URL}/inspect",
        files={"image": ("part.png", buf.getvalue(), "image/png")},
        data={"category": category, "mode": mode},
        timeout=60,
    )
    if response.status_code != 200:
        raise gr.Error(f"API error {response.status_code}: {response.text}")
    report = response.json()

    annotated = image.convert("RGB").copy()
    if bbox := report.get("bbox"):
        ImageDraw.Draw(annotated).rectangle(
            [bbox["x0"], bbox["y0"], bbox["x1"], bbox["y1"]], outline=(255, 0, 0), width=3
        )
    return annotated, report


with gr.Blocks(title="VLM Defect Inspection") as demo:
    gr.Markdown("# VLM Defect Inspection\nUpload a part image and get a structured defect report.")
    with gr.Row():
        with gr.Column():
            img_in = gr.Image(type="pil", label="Part image")
            category = gr.Textbox(value="pcb1", label="Category")
            mode = gr.Radio(MODES, value="hybrid", label="Mode")
            btn = gr.Button("Inspect", variant="primary")
        with gr.Column():
            img_out = gr.Image(label="Flagged region")
            report_out = gr.JSON(label="Report")
    btn.click(run, [img_in, category, mode], [img_out, report_out])

if __name__ == "__main__":
    demo.launch()
