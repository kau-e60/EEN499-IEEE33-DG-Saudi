# Third-party files and licences

Every third-party file is stored in this folder, so the page runs offline. Nothing is loaded from the internet.

| File | Project and version | Licence | Used for |
|---|---|---|---|
| `vendor/three.min.js` | three.js r128 (Three.js Authors) | MIT | 3D district view |
| `vendor/OrbitControls.js` | three.js r128 example `examples/js/controls/OrbitControls.js` | MIT | 3D camera |
| `vendor/CSS2DRenderer.js` | three.js r128 example `examples/js/renderers/CSS2DRenderer.js` | MIT | 3D bus and DG labels |
| `vendor/Sky.js` | three.js r128 example `examples/js/objects/Sky.js` (Preetham sky model) | MIT | 3D sky dome and sun |
| `vendor/chart.umd.js` | Chart.js 4.4.1 (Chart.js Contributors) | MIT | Charts |
| `vendor/xlsx.full.min.js` | SheetJS Community Edition 0.20.3 (SheetJS LLC) | Apache-2.0 | Export Excel (loaded only when the button is used) |
| `vendor/qrcode.js` | qrcode-generator 1.4.4 (Kazuhiko Arase) | MIT | Footer QR code, generated in the page |
| `tests/vendor/jsQR.js` | jsQR 1.4.0 (Cosmo Wolfe) | Apache-2.0 | Node test only: decodes the footer QR and checks that it is the project URL |
| `vendor/fonts/Poppins-*.ttf` | Poppins (Indian Type Foundry) | SIL Open Font License 1.1 | Headings |
| `vendor/fonts/Inter-*.otf` | Inter (Rasmus Andersson) | SIL Open Font License 1.1 | Body text |

## Own work (no third-party assets)
- **3D materials and textures:** sand, asphalt, paving, gravel, concrete, plaster facades with window grilles, night window masks and light glow. They are drawn in code on canvas in `js/view3d.js`.
- **Equipment art:** pad-mount transformer, genset container, PV panel, rooftop AC and substation fence, drawn in code in `js/textures.js`. SVG copies are in `assets/svg/`.
- **Building and equipment models:** villas, shops, school, a generic mosque block, substation, poles and DGs, built from three.js primitives in `js/view3d.js`.
- **Logo:** `assets/logo.webp`, the team's project logo.
- **Home page still:** `assets/hero-3d.webp`, a screenshot of this demo's own 3D view (`tools/shots.mjs hero`).
- **Team portraits:** `assets/team/*.webp`, the team's own photos (placeholders with initials until the photos are added). Icons on the home page are simple shapes drawn in the page; no brand logos are used.

Apart from the team's own portraits there are no photographs, brands, logos of other organisations or real landmarks. The 3D district is labelled "Illustrative layout". No CC0 model or texture packs were needed; if any are added later, list them here.

## Data credits
- IEEE 33-bus test feeder: M. E. Baran and F. F. Wu, IEEE Trans. Power Del., 1989; MATPOWER `case33bw` (R. D. Zimmerman et al., IEEE Trans. Power Syst., 2011).
- Load shape: Saudi Electricity Regulatory Authority, Annual Statistical Booklet for Electricity 2024, pp. 47-48.
- `tests/reference/*.csv`: outputs of the team's own MATLAB code, used as the cross-check reference.
