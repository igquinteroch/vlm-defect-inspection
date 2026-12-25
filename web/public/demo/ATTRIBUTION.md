# Attribution

The photos in `boards/` and `references/`, and those in `../samples/`, come from the **VisA** dataset (`pcb1`-`pcb4`), by Amazon.

- **Dataset:** <https://github.com/amazon-science/spot-diff>
- **Paper:** Zou, Y., Jeong, J., Pemula, L., Zhang, D., & Dabeer, O. (2022). *SPot-the-Difference
  Self-supervised Pre-training for Anomaly Detection and Segmentation*. ECCV 2022.
  <https://arxiv.org/abs/2207.14315>
- **License:** [Creative Commons Attribution 4.0 International (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/)

## Changes made

- Photos reduced to 960 px on their longest side and converted to WebP, with some quality loss.
- Renamed: file names are the inspection ids of this project.
- In `../samples/`, the `.jpg` files are the original photos, unchanged except for their names. The `.webp` files are
  reduced copies (960 and 320 px).
- The images in `docs/assets/` are recordings of the web app that show some of these photos.

Files ending in `-heatmap.webp` are not part of VisA. This project generated them from the photos with
its PatchCore models.

The CSV files in `exports/` hold this project's inspection results. Dates, batches and operator
decisions in them are simulated.

The original authors do not endorse this project. The rest of the repository is under the MIT license;
these photos stay under CC BY 4.0.
