# Annota

A local computer vision workspace with project management, image import, bounding boxes, polygons, classes, per-image history, review, filtering and detection dataset exchange.

## Run

Use Node.js 22.18+ and npm (developed with Node 26.14 and npm 11). From the repository root, run `npm ci` once with internet access. The native better-sqlite3 dependency may require a compiler and Python if a matching prebuild is unavailable.

```sh
npm run dev
```

Open http://localhost:5173. Keep the command running while using the application. Vite forwards /api to Fastify on localhost port 5174. Both processes run locally. Fonts and icons ship with the application. No account, cloud service, service worker or internet connection is required at runtime.

Press **N** to create a project, **B** to toggle the sidebar and **?** for shortcuts. Select a project in the sidebar or on Home. A URL fragment stores the selected UUID. The grid preference is browser-local.

Use the pencil or trash icon under **Project details** in the sidebar to rename or delete the open project. Renaming preserves IDs. Close other tabs editing that project, finish transfers and resolve unsaved changes before deletion. Enter the exact name to confirm. Deletion permanently removes the project, its stored images, annotations, history and server-side exports. Files outside Annota such as imported sources and downloaded ZIPs remain untouched. An interrupted cleanup retries on the next startup. Run only one server per data directory.

## Import and browse images

Open a project and select **Import files** for one or more images or ZIPs. Use **Folder** for nested directories in browsers that support directory selection. Keep the tab and server open during import. You can switch projects while the import runs. Each completed image is saved independently. If interrupted, reselect the source to pick up missing images. Identical bytes are skipped within a project using SHA-256, even under another filename.

Select a thumbnail or use **←** and **→** to navigate. **Gallery** toggles the list, which starts collapsed on narrow screens. The last position is saved per project in this browser. The footer shows the path, oriented dimensions, format and size.

- Supported still images are JPEG, PNG and WebP, up to 64 MiB and 100 million pixels each. Originals remain unchanged. Sharp applies EXIF orientation to the displayed dimensions and WebP thumbnails.
- ZIPs can contain up to 50,000 entries, 2 GiB compressed and 20 GiB expanded. Entries are processed individually. Encrypted files, nested ZIPs, invalid paths and non-images are unsupported. An invalid archive may stop partway through. Completed images remain in the project.
- Use **Dataset ZIP** for existing annotations. The image-only controls report skipped files. Review skipped totals and up to ten examples in the import report. File progress counts a ZIP as one input. The image list refreshes during long imports.

## Import an annotated dataset

Choose **Dataset ZIP** in the target project, select a format, and provide one ZIP containing both images and detection annotations. **Import files** and **Folder** remain image-only workflows. Resolve any unconfirmed editor changes before exchanging datasets.

| Format | Annotation files | Coordinates |
| --- | --- | --- |
| YOLO detection | `data.yaml` with names, or `classes.txt`, and matching per-image `.txt` files | Zero-based class number, normalized center X, center Y, width, height |
| COCO detection | JSON with images, categories and annotations, optionally one file per split | Pixel X, Y, width and height from the top left |
| Pascal VOC | One XML per image with filename, size and object boxes | One-based inclusive integer bounds on export, rounded outward. Zero minima on import are treated as the image edge. |

- Match classes by name ignoring case. The importer reuses existing class IDs and creates missing classes. It maps COCO category IDs and YOLO class indices to those project IDs. It rejects ambiguous image references and conflicting classes.
- Use `train`, `valid` (or `val` or `validation`) and `test` directories to preserve assignments. YOLO image path lists named after those splits and Pascal VOC stem lists under `ImageSets/Main` are also supported. No paths from an archive are opened on the host. Use standard directory names for YOLO rather than relying on custom paths in YAML.
- The importer validates coordinates, annotation references and declared image dimensions before committing the dataset in a single SQLite transaction. The same image bytes can be matched to an existing untouched image while retaining its UUID. Repeated images in the archive and attempts to overwrite existing edits fail. Import into a separate project to compare versions.
- These are detection adapters. YOLO polygons, COCO masks, keypoints and crowd annotations, and VOC segmentation and non-default object flags are unsupported. Convert these explicitly before import. Missing per-image labels leave images unlabeled. Avoid mixing annotation formats in one archive.
- The image ZIP limits above apply, with a 64 MiB limit per entry and 128 MiB total annotation metadata. Keep the server running through validation and import.

## Export a detection dataset

Select **Export**, choose a format, and keep the imported splits or assign whole percentages totaling 100. Keeping splits sends unassigned images to train. Custom assignment sorts by image hash and distributes rounding remainders deterministically. It does not change the project's stored split metadata. All saved images are included, including unlabeled images and those outside the current filters.

Select **Create ZIP** and then **Download ZIP**. The app stores completed archives in `data/exports/` and tracks them in `export_jobs`. Recent archives are available in the export dialog. ZIPs contain detection data and images. Keep the complete data directory as a backup for UUIDs, review status, history, colors and original polygon vertices.

- YOLO uses split-specific images and labels directories plus a root YAML file. COCO uses a separate `_annotations.coco.json` beside each split's images. Pascal VOC pairs XML files with images and only represents classes used by objects.
- Export blocks polygons by default. Opt in to enclosing boxes for a detection-only copy. Project polygons remain unchanged. EXIF-rotated images are oriented during export so coordinates align. If filenames collide within a split, extra copies go in UUID subfolders.
- Annota never uploads data. When online, use [Roboflow's upload workflow](https://docs.roboflow.com/datasets/create-and-upload/adding-data) with an object detection project. Verify the split and annotation preview before proceeding. Automated tests validate local archives and round trips. They do not exercise an external account.

## Annotate an image

Select **Add class** in the project or the inspector. Choose a color and name. The class list shows project-wide annotation counts. Use the arrows to reorder classes or the pencil to edit them. Class IDs stay stable. To delete a class, first remove or reassign every annotation using it. Confirming deletion also removes history snapshots containing that class.

Choose a class for new boxes, press **R** and drag across the image. The editor returns to selection mode after each box. Drag a box to move it or drag a handle to resize it. Select overlapping boxes by their number in the inspector. Use **Selected class** to reassign one or more selected boxes. The inspector shows normalized top-left X and Y, width and height.

Press **P** and click at least three distinct points to draw a polygon. Click the first vertex, click **Finish**, or press **Enter** to close it. Backspace removes the last point. Escape cancels the outline. Once selected, drag the polygon interior to move it, drag white handles to edit vertices or drag a colored midpoint to insert one. Alt-click (Option-click on macOS) removes a vertex when at least three valid vertices remain. Polygon coordinates and the derived bounding rectangle are normalized.

| Action | Input |
| --- | --- |
| Select, draw box, draw polygon, pan | V, R, P, H |
| Undo, redo | Ctrl or ⌘ + Z, Ctrl or ⌘ + Shift + Z |
| Extend or reduce selection | Shift + click |
| Duplicate, delete | Ctrl or ⌘ + D, Delete or Backspace |
| Cancel drag and deselect | Escape |
| Zoom around pointer | Scroll wheel |
| Zoom around center | + or − |
| Pan from any tool | Middle button drag |
| Fit, actual size | F, click zoom percentage |
| Show or hide annotations | Eye button |

## Review and recovery

Use the review selector to set **Unreviewed**, **Approved** or **Needs changes**. Changes to image annotations reset review to Unreviewed. Combine the annotation, review and class filters above the image. Navigation follows matching images. If a saved edit removes the current image from the results, clear filters to find it again.

Each completed annotation and review edit updates SQLite and its undo history in one transaction. Each image retains up to 100 prior states across restarts. Undo restores the review status with the annotations. New edits clear redo. Project-wide class changes are outside the image history.

Wait for **Saved** before closing. While an edit is awaiting confirmation, the browser stores a recovery copy in local storage when space permits. Reopen the image at the same localhost address in the same browser to recover a failed save. **Retry save** resubmits it with the original mutation ID to avoid duplicate history. A stale revision is rejected if the image or class list changed in another tab. **Reload editor** discards an unconfirmed edit after confirmation. Unfinished polygon vertices are stored in session storage for the current tab and survive reloads. Close the polygon to persist it in SQLite.

## Build and verify

- `npm test` runs Vitest geometry checks and backend tests against temporary SQLite databases.
- `npm run build` type-checks and compiles both packages.
- After building, `npm run test:e2e` starts the compiled application on localhost port 5199 with separate test storage. It uses installed Google Chrome on macOS if available. Otherwise run `npx playwright install chromium` while online before testing. Playwright blocks external HTTP requests.
- After building, stop the development server and run `npm start` for a single local Fastify process serving both UI and API on port 5173.
- Run `E2E_DEV=1 npm run test:e2e` on macOS or Linux to test the development server and proxy on isolated ports 5197 and 5198.
- Run `GALLERY_SIZE=10000 npm run test:e2e -- --grep 'imports files'` to test a ZIP of 10,000 small generated PNGs. Playwright uses its own test-results directory and clears it on the next run.

- Run `HD_COUNT=1000 npm run test:e2e -- --grep 'full HD'` to generate a full-HD YOLO ZIP, import it, open the last image and generate a COCO archive. Allow 3 GiB free for this test. Run benchmarks separately since Playwright clears test storage between runs.

### Milestone 6 measurements

Single production runs on the development machine, excluding fixture generation. Timings vary with image content, disk and CPU.

| Synthetic dataset | Verified result |
| --- | --- |
| 10,000 small PNGs in one ZIP | 10.49 s to import, 11 gallery rows rendered at the end of the list |
| 1,000 JPEGs at 1920 × 1080 with one box each, 715 MB ZIP | 10.27 s YOLO import, 0.46 s to open the workspace and load the last original, 2.05 s COCO export |

The browser tests restrict HTTP requests to the local app origin. They simulate connection and file failures. They do not disconnect the host network, test 10,000 full-HD photographs at once, or upload to Roboflow.

## Architecture and storage

- `apps/web/src/features/annotation` contains a Konva overlay, the editor and a rendering-independent geometry module. The overlay and image share a transform in CSS pixels. `apps/server/src/services/editor.ts` validates normalized box and polygon geometry, image ownership, class references and revisions. A save accepts up to 10,000 annotations for one image, 10,000 vertices per polygon and a maximum request size of 4 MiB.

- `apps/web` contains React, Tailwind, a locally maintained shadcn-style button, Radix dialogs, Zustand state and a same-origin API client. The gallery requests pages of metadata, renders visible rows with overscan, and loads the selected original separately.
- `apps/server/src/routes/images.ts` serves project-scoped pages and immutable image streams. Uploads use a raw binary request per source. The browser schedules two uploads per batch. The server bounds concurrent imports to four. ZIP entries stream to temporary files and Sharp processes thumbnails asynchronously. UUIDs determine storage paths under `data/original/` and `data/thumbnail/`. Names and relative paths are metadata only.
- `apps/server` separates Fastify routes, Zod validation, project operations and Drizzle database access. GET and POST /api/projects list and create projects. The server generates UUIDs. Project names are labels, never file paths.
- `apps/server/migrations` contains versioned migrations applied on startup. Edit the schema and run `npm run db:generate` to create a migration for review. Do not edit migrations already applied.
- The default database is `data/annota.sqlite`. Set ANNOTA_DATA_DIR to an absolute path to override it. Stop the server and copy the entire data directory for backups. Clearing browser storage does not delete projects. This is intended for a trusted single-user machine. Data is unencrypted.

- `apps/server/src/adapters/` contains independent detection adapters. The dataset services validate metadata, stage files and stream ZIP output.
- PATCH and DELETE /api/projects/:id accept a JSON body with the new name or the current name for deletion. SQLite records pending file cleanup in the same transaction as project removal. The server retries incomplete deletions on startup.
# annota
# annota
# annota
