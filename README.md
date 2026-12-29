# VTS Hub: Vegetated Treatment Systems (prototype)

Open materials for operating and maintaining vegetated treatment systems (VTS) in the Salinas Valley, California: sediment basins (SB), treatment wetlands (TW), vegetated ditches (VD), and woodchip bioreactors (WB).

**Status: draft prototype.** The manual content is not yet validated by the technical reviewer. Map statuses are demo data. Everything in this repository is public.

## What is here
| Folder | What it is |
|---|---|
| `docs/` | The web prototype (static site), published with GitHub Pages. The first prototype is in `docs/v0/`. |
| `tools/manual_builder/` | Notebook that builds the manual (PDF), checklists, forms, and diagrams from one Excel file. |
| `tools/plant_catalogue_builder/` | Notebook that builds the Plant Catalogue (VTS_D02) from one Excel file. |
| `tools/build_site_data.py` | Script that turns the two Excel files into the data the web prototype reads. |
| `docs/opportunity.js` | Suggested places for treatment systems (237 points, model version 2026-12-09a) for Start a project → Where should it go? Written by the notebook `07_public_export_all_places` in the ArcGIS project. Suggestions from a screening: a place of interest needs a site visit to confirm it. |
| `docs/where_layers.js` | Layers under that map: water flow and sub-basins (modeled from 2018 lidar), study area, rivers, river channel and wetlands, farmland, Water Board priority areas, CalEnviroScreen 5.0. No grower report values. |
| `data/geo/` | Site locations and watershed layers (GeoJSON) taken from the project's GIS file. |

## Publish the site
Settings → Pages → Build and deployment → Source: *Deploy from a branch* → Branch: `main`, folder: `/docs` → Save. The address appears on that page after a minute or two.

## Edit the content
1. Edit the Excel file in `tools/manual_builder/data/` (manual) or `tools/plant_catalogue_builder/data/` (plants).
2. Run the notebook in the same folder to rebuild the PDFs and Excel forms.
3. Run `tools/build_site_data.py` to refresh the web prototype.

## Sources and licenses
Each plant card and task lists its sources. Licenses for code and content are not set yet.
