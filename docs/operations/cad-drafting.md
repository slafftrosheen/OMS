# CAD drafting in the shared OMS canvas

Idea boards and order canvases use the same CAD tools and document format. CAD shapes and page settings are included in the existing canvas snapshot, autosave and revision flows. No database migration or external CAD service is required.

For the current angle tool, dimension controls, hairline outline defaults and corrected text settings, see [Measurements, outlines and text](canvas-measurements-outline-text.md).

For the 6000 mm order form, proportional production pockets and attachment cards, and the 10 mm default grid, see [Physical canvas defaults](canvas-physical-defaults.md).

## Finding the tools

The left toolbox gives Rectangle, Ellipse and polygon shapes separate positions. **Arc · three points** is in the curves flyout; **Circle · three points** is in the ellipse/circle flyout. Both are also available from the **Measure** docker. For an arc, click its start, a point along the desired arc, and its end. The middle point chooses the short or long arc. For a circle, click three points on its circumference. Numbered construction guides follow object snapping; Backspace removes the last point and Escape cancels the whole gesture. Coincident, collinear and out-of-range points cannot complete a shape. Guides are transient and never saved/exported. The resulting native arcs/circles remain analytic in DXF output.

Selected arcs have endpoint-angle handles and a middle radius handle. Dragging an endpoint retains the centre and radius; Shift snaps its angle to 15° steps. Dragging the middle handle changes radius. Bounding-box resize/rotation targets are hidden for a single arc so they cannot intercept those handles. Numeric width/height/rotation in the property bar and Arrange commands remain available.

While **CAD polyline** is active, the property bar provides **Absolute X/Y**, **Offset ΔX/ΔY**, and **Length / angle** entry. Add the first point using absolute coordinates or the mouse; offsets and polar segments start at the last committed vertex. Typed points use the saved origin, unit and scale, with Y increasing up and positive angles counterclockwise. On uncalibrated pages the fields explicitly show px and still use Y-up. Numeric input bypasses snapping so the requested coordinates remain exact. Enter in either field adds a point; **Back**, **Finish**, and **Close contour** share the mouse tool's single undo transaction. Pointer movement shows the pending segment's length and angle. An explicit final point equal to the start is removed when closing, leaving one seam node. The draft controls are transient and never enter saved document data.

**View → Snap options → Perpendicular / Tangent** enables construction from the last polyline vertex or first two-point dimension point. Perpendicular targets include finite straight edges, original Bézier spans, circles, ellipses and the drawn sweep of an arc. Place the start, then move near the desired connection. When several perpendiculars exist, the cursor picks the closest candidate within the screen-pixel snap distance. Tangents to circles, ellipses and arcs are available from outside the underlying ellipse. Bézier tangents use the original cubic. The options persist with the page and respect transformed groups, Ctrl bypass and Shift angle priority. Straight connections export as DXF LINE entities. Nearest point and segment trimming compare candidate positions on the original ellipse, arc or Bézier, including visible endpoints.

The **Text** docker offers **New outline lettering…**, including when no text is selected. An uncalibrated document opens units first and continues into lettering after **Apply settings**. New outlines support left/centre/right multiline alignment, letter spacing from −50 to 200 percent of the font em, and baseline spacing from 0.5 to 5 em. Alignment uses shaped advances, including spaces. Tracking retains ligatures and does not insert spacing before zero-advance marks; connected scripts and negative spacing still need visual review. **Outline height** is the complete ink block, so changing line spacing redistributes the block within that height. Font, text, alignment or spacing changes invalidate an existing preview. The result is editable curves with the source text/font/layout retained as metadata, not live editable typography. For selected native text, **Convert to curves** first applies the Text docker's pending content, font, size and alignment, then opens the selected-text outline review.

**Measure** reports selection extents, total supported curve length, open/closed contour counts, and radius/diameter/sweep for a single circle or arc. Group descendants are counted once, including hole contours. Circles, arcs and straight segments use analytic lengths; Bézier/ellipse lengths show **≈** and target a total numerical error of 0.001 mm (0.001 px on uncalibrated pages). This does not include the fitting error of imported/traced curves. A work limit bounds calculation time; objects exceeding it are excluded and counted alongside unsupported objects. Partially clipped artwork, imported raster pages, live text, forms and annotations are excluded. Fully contained frame children can be measured. Length is a geometry measurement, not CAM travel, kerf compensation or automatic bend allowance.

The shared CAD docker has a **CAD task** selector: **Create geometry & text**, **Edit curves & shapes**, **Document & measurements**, and **Import / export DXF**. Only the selected task is visible; switching tasks retains drafts and prepared previews. File → DXF opens interchange, Layout → Document opens settings, F10 opens nodes, and Ctrl/Command+Q opens selected-text conversion or geometry conversion. Object → Arrange contains stacking, rotation, mirror, alignment and distribution commands.

## Returning to a drawing detail

Open **Window → Dockers → View Manager** with **Ctrl+F2**. Zoom and pan to a detail, enter a unique name and save. Use the row or the zoom list to return to its centre and magnification, even after resizing the window. Each page holds up to 32 views with names of up to 64 characters. Use the row controls to update a view from the current camera, rename it or delete it. These changes are undoable and saved with the page. Read-only users can recall a view.

**Previous view** and **Next view** retrace recent camera moves on this page during the current session. A new move after going back clears the forward history for this page. Camera navigation leaves the artwork undo stack alone. On a sized sheet, **Zoom to page width** and **Zoom to page height** centre the sheet with 16 screen pixels of clearance on each fitted edge, subject to zoom limits. The other dimension may extend beyond the window.

## Drill rows on straight edges

Select a two-point straight line or select two adjacent nodes on a straight segment with **F10**. Open **Layout → Drill row** or the **Dimensions** flyout. The square marks the start of the reference edge. Start and end allowances measure to the hole centres. A positive offset places the row to the left when looking from start to end.

Choose **Hole count** or **Maximum pitch**, then enter the diameter and allowances in the drawing unit. A 100 mm edge with 10 mm allowances at both ends and a 25 mm maximum pitch gives five holes at 20 mm. Check the actual pitch and preview. Rows accept 2–200 holes and reject touching or overlapping circles. The tool creates a group of native circles on the page and leaves the reference edge in place. Undo removes the row together. Check edge clearance against the stock before cutting.

Drill rows, constructed straight segments and production clipart use the current document outline, which defaults to a hairline.

## Bolt circles

Select one native CAD circle and open **Layout → Bolt circle** or the **Dimensions** flyout. Enter 2–200 holes, their diameter and the radial inset from the reference edge to each hole centre. A negative inset puts the centres outside the reference. On a Ø100 mm circle, a 10 mm inset gives a pitch circle of Ø80 mm.

Angles start at the positive X axis. Positive sweeps run counterclockwise. A full turn spaces the holes evenly without repeating the starting point. A partial sweep includes both endpoints. Four holes over −180° give a −60° step. Check the preview and the straight distance between adjacent centres. Touching or overlapping holes block creation, including across the gap between the last and first holes. The tool warns when holes meet the reference edge. Check the actual stock clearance before cutting. The result is a separate group of native circles.

## Contour series

Choose **Effects → Contour (offset)** or press **Ctrl+F9**. Use **Single offset** for one signed distance. For a series, choose **Outside / left**, **Inside / right**, **Both sides** or **To centre**. Closed shapes on the same level contribute one combined region, including its holes. For a single open polyline or circular arc, read left and right looking along the path from start to end.

Choose 1–64 steps per side. Enter either the spacing or the final reach per side. With **Both sides**, two steps and 10 mm reach, a Ø100 mm circle produces Ø80, Ø90, Ø110 and Ø120 mm circles. **To centre** takes a spacing and stops before the next inward step empties the region. Increase spacing if more than 64 steps would be needed. A fixed count must fit in full.

Review the dashed originals and check for holes closing, regions merging or a contour splitting. Each distance is measured from the original geometry. A single native circle or circular arc stays native for DXF. Other closed curves use the preview tolerance. Series preserve the originals and use the current outline on the top source's production layer. Clear **Group new contours** to select the outputs individually. Changes to the originals after Apply leave the generated paths in place.

## Spirals

Open **Shapes → Spiral** in the toolbox. Set the outer ellipse width and height, centre, start angle, direction and number of turns (0.25–64). Set the starting radius as a percentage of the outer radius. Choose uniform spacing or increasing spacing with a growth percentage per full turn. The outer ellipse defines the construction size. A fractional turn may leave the visible bounds smaller.

Preview and apply to create one open Bézier curve with the current outline. Use **F10** for node edits. The curve has a 0.005 mm fitting tolerance. Reduce the turn count, growth or size if a pattern exceeds the node or precision limits.

## Blend between paths

Select two open paths or two closed paths on the same page, group or frame level. Each must have one contour. Choose **Effects → Blend** or use the **Interactive effects** flyout. Check the two names shown in the panel. **Swap roles** exchanges the first and second sources for this operation without moving the artwork.

Choose one intermediate object to enter a percentage from the first source. For a series, choose 2–64 objects with even spacing or a tighter distribution near either end. Three evenly spaced objects appear at 25%, 50% and 75%. **Closer to first** places them at 6.25%, 25% and 56.25%. The defaults group the results and preserve both originals. These are editable copies. Changes to a source after Apply do not regenerate them.

Automatic matching keeps native circles circular and interpolates Bézier controls when node counts match. For different node counts or **Distance along each path**, a series uses sampled straight segments. A single intermediate can use the curve fitter. Review the dashed sources, result contours and colour samples before applying. Changing the inputs or selection requires a new preview.

RGB blending changes solid colours, width and opacity. Turn it off to use the second style, including for print inks or a mix of hairline and regular outlines. The second object's production layer is used for the intermediates. Gradient, raster and clipped vector fills are excluded. Check for overlapping cuts in **Production check** before sending a blend to a machine.

## Centrelines and common tangents

Select two open paths or two closed paths and choose **Effects → Centreline**. Closed paths with matching node counts align their starting points and pair the nodes around the loop. This preserves the averaged Bézier handles. For differently spaced nodes, use **Distance along each path**. The result follows corresponding distances around each loop and the preview reports when it uses sampled segments or fitted Béziers. Choose the path direction if the automatic pairing is unsuitable. Each source must be a single contour.

For two concentric native CAD circles, automatic pairing and automatic matching create a circle at the mean radius. Rotating either source leaves that radius unchanged. For example, 60 mm and 80 mm radii give a 70 mm centreline. A manual direction or distance-based match uses the general contour workflow.

Select two circles or circular arcs and choose **Effects → Common tangents**. **Outer** connects the same side of both curves and **Crossed** connects opposite sides. **All available** shows both families where the geometry permits them. The preview only offers segments whose two contact points lie on the drawn curves. Apply creates separate editable segments with the current outline settings and keeps the selected curves. The segments export as DXF LINE entities.

Both previews show the source paths as dashed outlines. Applying the reviewed geometry is one undo step.

## Circular outline lettering

Open **Text → New outline lettering…** and choose **Baseline → Circular arc**. Radius uses the current drawing units; **Centre X/Y** positions the circle centre, and **Straight outline height** sizes the unbent ink before placing letters. Each shaped glyph rotates onto the baseline without warping its contours or Bézier controls. The resulting bounding-box height is generally different from the straight height. Radius is never changed automatically to fit the text.

**Reference angle** uses 0° to the right and 90° upward. **Anchor at reference angle** places the start, centre or end of the complete shaped text advance there, including spaces and tracking. Circular text defaults to the centre anchor. For a badge, use clockwise at 90° for the top and counterclockwise at −90° for readable lettering along the bottom. Both runs can share the same centre and radius. Normal line alignment and circular anchoring keep separate drafts.

The preview reports the actual result bounds, baseline radius and occupied angle. Only one line is supported, and a run exceeding one complete turn is rejected; increase the radius or reduce the height, spacing or text. Ligatures remain shaped as one glyph, and zero-advance combining marks rotate with their preceding base glyph. This does not preserve every cursive connection, prevent letter overlap or perform optical kerning. Review the counters, joins and spacing before production, particularly on tight radii or with negative tracking. Vertical or backward-advance font layouts are refused.

Apply creates editable curves in one undo operation using the existing save and export flows. The source text, font, layout and physical arc parameters remain metadata; this is not live text attached to an editable guide path. Selected native text conversion remains unchanged. Automatic reflow after editing the radius remains outside this addition. For a baseline drawn on the canvas, use the selected-curve workflow below. Changes to inputs, selection, document units or geometry invalidate the preview; read-only, coordinate, capacity and persistence limits still apply.

## Lettering along a selected curve

Select one polyline, single-contour Bézier curve, or straight native line. Open **Text → New outline lettering… → Baseline → Selected curve**. Start/centre/end alignment uses the full shaped advance along the guide. **Along-path shift** and **Distance from path** use drawing units; positive distance is to the left of travel (above a rightward baseline). Reverse changes travel direction and the side used by positive distance. An open guide rejects text extending beyond either end; a closed guide wraps the shift but accepts at most one full circuit.

Glyphs rotate rigidly onto the original curve tangent. Guide length and distance sampling target 0.001 mm numerical accuracy under a work limit; outlines are not flattened. The guide stays unchanged, and Apply adds editable letter curves in one undo step. This is a placement operation: editing the guide later does not reflow existing letters. Review spacing at sharp corners, tight bends and joined scripts; the tool does not prevent overlaps. Convert circles/arcs to curves first. Multiple contours, clipped/bound objects and form/frame children are refused.

## Replace colour

Select artwork or a group and choose **Edit → Replace colour**. With no selection the scope starts on the current page. Check the scope, choose a source swatch and enter the replacement with the picker or an exact RGB hex value such as `#FF5500`. Use the filter to narrow palettes larger than 256 colours.

Choose solid fills, outlines or gradient stops. Stops are opt-in. **Preview matches** counts affected objects and occurrences per channel. Confirm with **Replace all**. Changing the drawing, selection or replacement settings requires a fresh review. One undo restores the entire batch.

The command searches editable CAD objects and group members. It preserves print inks, image fills, clip masks and gradient geometry. It skips locked artwork, frames and order forms. Select the RGB channel you intend to change before applying a page-wide replacement.

## Attributes eyedropper

Choose **Attributes eyedropper** in the left toolbox, click the source, then click each target. The original selection stays intact. The property bar shows the sampled object, colour chips and opacity. Clear any properties you want to keep on the targets. **Shift-click** samples another object and preserves the disabled properties shared by both sources. A locked reference can be sampled. It blocks painting onto artwork underneath it.

A click affects one object inside a group. **Apply to selection** processes the entire selection, including compatible group members, in one undo step. If a target is incompatible, the whole selection stays unchanged. Press **Esc** to return to Pick. Double-click the tool for the existing Copy appearance panel. The right-click **Fill and outline** submenu shares this clipboard and can apply only the fill, outline or opacity.

CAD gradients fit each closed target. On open paths use outline or opacity. Native drawing styles share one colour between fill and outline. Across native and CAD objects, use opacity alone. The clipboard excludes embedded artwork, clipping paths, fonts and text.

## Gradient fills

Select one closed curve, including compound lettering with holes, then choose **Object → Fill and outline → Fountain fill** or open the **Fill** flyout. Choose **Linear** or **Radial**, edit the stops and choose **Review gradient → Apply gradient**. Apply and Clear each use one undo step.

Linear direction uses local object coordinates, with 0° pointing right and 90° up. A new linear gradient spans the projected curve bounds. A new radial fill uses a centred ellipse fitted to the bounds. Gradients support 2–256 opaque RGB stops plus overall fill opacity. The first and last stops stay at 0% and 100%. Interior stops can share a position to create a hard edge.

Drag the marker or type a percentage, then choose **Insert here** to sample the ramp at that position. At a hard edge this uses the outgoing colour. **Add colour** splits the widest gap. **Space evenly** keeps hard edges together. **Mirror colours** makes a return trip through the ramp and **Repeat twice** places two copies end to end. Both require at most 128 starting stops. **Reverse colours** reverses both the colours and their positions.

Editing colours and stops preserves imported affine mappings and radial focal points. Changing direction, changing the gradient type or enabling **Fit gradient to curve** fits the gradient to the current bounds. Applying a gradient replaces any material image fill. **Clear gradient** restores the underlying plain fill with the current fill opacity. Undo restores the replaced gradient or image. Native resizing continues to transform the fill with the curve.

The contours, holes, outline settings, groups, object opacity, measurements and DXF geometry remain unchanged. SVG/PDF and opaque EPS retain vector gradient shading rather than a raster preview. EPS transparency is explicitly reported. Locked/read-only objects, protected form children, clipped or linked curves, open contours and imported raster-page boundaries are refused. Selection, geometry, units or option changes invalidate a prepared review; the existing save budget and atomic rollback checks apply.

## Material image textures

Select a closed curve (including compound lettering with holes), then open **CAD → Edit curves & shapes → Fill & outline → Material texture**. Convert native shapes to curves first. Choose a PNG, JPEG or WebP, or choose **Material source → Load material**. Loading prepares an editable draft; only **Review material → Apply material** changes the object.

**Built-in materials** provides original, seamless 256 × 256 px illustrations: Oak (120 mm tile), Brushed aluminium (80 mm), Concrete (120 mm), and Carbon fibre (20 mm). They are generated locally and embedded as ordinary image fills, without an upload or network request. These are illustrative finishes, not calibrated scans or 3D materials. Adjust tile width, rotation and opacity before applying.

**From this drawing** lists textured curves on the current page, including locked source objects. Reuse preserves the source image, physical tile width, rotation and opacity; it resets offsets to centre the image on the target. The source stays unchanged and the new fill is independent. Existing private image references are retained without another upload. This picker is scoped to the current drawing, not a shared cross-project library. For continuous grain between objects, use the alignment workflow below.

Mapping modes:

- **Cover object** preserves the image aspect ratio and covers the object bounds. Scale is a centred zoom from 100–2000%.
- **Repeat tiles** repeats the image at a physical tile width, displayed in the current drawing unit. Height follows the image aspect ratio. X/Y offsets position the centre cell relative to the object's local centre (X right, Y up). Width accepts 0.01–1,000,000 mm; offsets accept ±1,000,000 mm. Use a seamless source image to avoid visible joins.
- Both modes support counterclockwise rotation and opacity. The original contours and fill rule clip the image, including letter holes.

Saved tile controls are derived from the current mapping after resizing, document-scale changes and node edits. Changing display units preserves physical values. Unsaved controls keep their requested physical values when the document scale or curve bounds change; any prepared review becomes stale. Native resizing scales the texture with the object; reapplying a tile restores the source image's aspect ratio. This is 2D visualization, without 3D shading or displacement.

Review accepts at most 4096 bounding cells per object. PDF/EPS export allows at most 10,000 image placements overall and reports excess density rather than silently dropping tiles. SVG uses a native pattern; PDF/EPS reuse one image resource per object, with repeated placements clipped to the original geometry.

To continue one grain or printed repeat over separate letters/panels, select **2–50 closed curves**, including a curve that already uses **Repeat tiles**. The same material section becomes **Align material across objects**. Choose **Material source**, then **Review alignment → Apply alignment**. The preview uses the objects' current page positions, rotations and group transforms. The source stays unchanged; other curves receive its image, tile placement and fill opacity while keeping their outlines, holes, object opacity and geometry. The update is one undo step.

This aligns the current layout; it does not create a live relationship. Moving a curve afterwards moves its texture with it. Run alignment again after rearranging if the grain should reconnect. Group containers, open/clipped/bound curves, and locked or protected objects are rejected; select the actual curve objects inside groups. Limits are 12,000 nodes per selection, 4096 tile cells per object and 10,000 cells overall. Growing the saved snapshot past its existing budget is blocked before any object changes. Shared private image references use the existing order/project asset mapping at save; no new image upload is required for alignment.

Original pixels are retained up to 25 MiB / 32 megapixels (maximum 16,384 pixels on either side). Small images fit in the canvas snapshot; larger ones use the existing private project/order asset storage. A drawing without an asset destination must be saved or opened in a project/order before a large texture can be used. Existing snapshot limits still apply. Clear and undo/redo preserve the geometry, and restored material settings can be edited again.

Canvas/SVG/PDF visualizations include the clipped texture. EPS accepts opaque images; transparency is explicitly reported as an omission. DXF and measurements use the unchanged manufacturing outlines, including holes. Imported raster-page rectangles remain excluded from cutting export. Texture-bearing objects retain the existing restrictions on destructive shaping and selected-node corner operations; clear the texture before those operations.

## Clipping artwork to a shape

Select CAD curves, paths, ellipses or arcs together with a closed curve or geometric shape. Open **Object → Clip artwork to shape**, choose the boundary, and use **Show boundary** to highlight the mask. **Apply clip** masks the artwork in place and selects the clipped objects. The boundary remains a separate drawing object. Use an unfilled boundary, or move it away after applying the clip. For other supported artwork, use **Convert to curves** before clipping.

The clip uses the boundary at the time you apply it, including holes in compound curves. Moving the boundary later leaves the mask in place. Moving the artwork carries its mask with it. **Release last clip** removes the most recent mask from each selected object with a clip. Both actions support undo.

Clips affect the on-screen artwork and artwork exports. DXF omits geometry whose cut lines a mask may affect. Use **Trim** or **Intersect** when the cut contours themselves need to change.

## Mirror copies across a line

Use **Object → Transformations → Mirror copy across line**. Select artwork together with a two-point straight guide, or select the artwork and enter the two axis coordinates in drawing units. **Preview** shows the axis and reflected curves. **Create mirrored copies** adds editable copies beside their sources in the object stack and selects the results as one undoable operation.

The tool preserves authored fill, outline, opacity and production-layer assignment. Bézier controls and straight segments reflect directly. Ellipses and arcs become Bézier curves. For grouped artwork, enter the group and select its individual objects.

## Repeat artwork along a path

Select page-level artwork or complete groups and a separate, continuous guide on the same page. Open **Effects → Repeat along path** and choose the guide. A line, polyline, single Bézier contour, arc, ellipse, or unlabelled geometric shape can guide the array.

**Evenly spaced** fills the usable path with the specified copy count. **Fixed pitch** advances by the exact centre-to-centre spacing along the sampled guide. Choose **Start**, **Centre** or **End** to place any unused length. **Fit to span** treats the pitch as a maximum and adjusts the interval to fill the span. For example, a 1000 mm open line and a 300 mm maximum give five copies at 250 mm. Closed loops count the seam once.

Start and end insets, pitch and side offset use the document units. **Reverse path direction** changes the start and heading. **Rotate copies with the path** follows the guide. Enter a positive rotation to turn copies counterclockwise, or enable **Turn every second copy 180°** to alternate orientation. Preview arrows show the applied rotation.

**Preview** shows the guide, copy bounds, pitch and number of objects. **Create copies** creates normal editable objects in one undo step and selects them. The original artwork and guide remain in the drawing. Use **Selected objects** in DXF review to export the new copies. Curved spacing is measured against a sampled guide. Use a straight line for exact linear pitch. A preview can contain up to 200 motif placements, subject to the drawing's object and storage limits.

## Quick transforms in Pick

Select one straight two-point CAD path or native line. **Fix start**, **Fix midpoint** and **Fix end** choose the point that stays in place during length and direction edits. The angle always runs from the first endpoint to the last. Positive angles turn counterclockwise. Choose **XY** for absolute endpoint coordinates in the current drawing units. Editing one coordinate leaves the other endpoint fixed and keeps aligned dimensions attached. Press Enter to commit or Escape to cancel.

Select artwork and choose one of the nine reference points beside X and Y. The four buttons beside the angle field rotate 90° in either direction or mirror horizontally or vertically in page axes. **Shift-click** a button to transform a copy and leave the original in place. For example, choose the middle-right reference and Shift-click the horizontal mirror to create a matching panel immediately to the right of an unrotated original.

For one object, the reference follows its local bounds. Multiple objects and groups use the combined page bounds. Convert text and asymmetric native shapes to curves before mirroring. Each completed operation uses one undo step.

## Precise rotation and circular copies

**Arrange → Rotate / circular copies** rotates a selection around its centre, the document origin, or a custom X/Y point. Coordinates follow the saved drawing unit, origin and scale; uncalibrated documents explicitly use px with Y up. Positive angles turn counterclockwise. The operation preserves native geometry, text, images, curve controls and group ancestry rather than flattening them.

Choose **Circular copies** for additional copies of the complete selection. **Evenly around a full circle** uses `360 / (copies + 1)` so the original is included once, with no extra copy at 360°. Enable **Clockwise** to reverse the ring. **Fixed angle step** supports clockwise or counterclockwise patterns spanning less than one turn. **Fit to arc** includes the end of a signed sweep. For example, enter three additional copies and −120° to place copies at −40°, −80° and −120°. **Rotate copies with the pattern** rotates each motif; turning it off translates the complete selection by the movement of its centre, preserving every member's orientation and relative spacing. Upright copies with a coincident pivot are rejected because they would all occupy the original position.

**Review placement** shows the original and result selection bounds, the pivot, angle step and generated object count (including group children). It is a placement preview, not a cut-path or collision review. Any input, selection, document or settings change invalidates the review. Apply is one undo step; partial duplication, rejected updates or payload overflow roll back. Up to 200 additional motifs and 500 generated shapes are allowed, within the existing page, coordinate and document-size limits. Forms, production containers, locked descendants, bound objects and children with frame clipping are rejected. No machine toolpaths, nesting or overlap removal are generated.

## Swapping positions

Select two objects or groups and open **Object → Transformations → Swap positions**. Choose both axes or just horizontal or vertical. The nine reference points use the page-aligned bounds of each object. For example, choose the top-left reference and horizontal only to exchange the left edges of two different-sized signs while keeping each at its current height. Preview the before and after coordinates, then apply. The artwork keeps its size and rotation.

## Aligning and distributing artwork

Select two or more objects with Pick and choose **Align and distribute** on the property bar, or press **Ctrl+Shift+A**. In the **Arrange** docker, choose the last selected object, selection bounds, a named object or the physical page as the alignment reference. A named object stays fixed. Alignment uses page-axis CAD geometry, including curve and ellipse extrema, and excludes outline thickness. Groups count as one object even when a descendant is also selected.

With a physical page set up, **P** centres the whole selection horizontally and vertically in one undo step. To centre each object separately, choose **Page edges and centre**, clear **Keep relative positions**, then click **Centre on page**. This can stack objects on top of each other.

On a Cyrillic keyboard layout, use the same physical letter keys for workspace shortcuts. For example, **З** on the Russian layout occupies the **P** key. The shortcuts stay out of text and numeric entry.

**Distribute objects** offers six spacing methods.

- **Equal gaps** fixes the outer two objects and equalizes the clear space between neighbours. With three or more independent objects, the Pick bar and Object menu offer this directly in either axis. Insufficient room cancels the command.
- **Left / top edges** and **Right / bottom edges** space the chosen edges evenly between their two extremes. For angled distribution, leading and trailing edges follow the travel direction. Reversing travel swaps those edges.
- **Equal centres** keeps the two extreme centres fixed. As with edge spacing, this requires at least three objects and can overlap differently sized objects.
- **Equal gaps and margins** uses the full physical width or height. For two or more objects it makes the space at each page edge equal to every internal gap. Three 100 mm panels across a 500 mm page leave four 50 mm gaps. The other axis stays unchanged. This option requires a page size and enough space for all objects along the chosen axis.
- **Exact gap** accepts a nonnegative distance in document units, or px before calibration. Keep the left/top item, right/bottom item, or a named selected item fixed. The other items are spaced outward on either side of that anchor in their existing order. Zero creates touching bounds. The input retains its canvas distance when document units/scale change, consistently with the existing repeat-grid controls.

Horizontal and vertical operations only translate objects. Geometry, rotation, groups, text and appearance remain intact, and the edit is one undo step. Coincident positions sort by stable object ID. An already correct arrangement does not create an empty history entry. No automatic scaling, kerf allowance, glyph kerning or overlap removal is performed.

Locks, read-only mode, protected forms and their descendants block mutation. Frames, production containers, frame children, bound objects and clipped artwork are excluded. Supported groups cannot contain these excluded objects. Coordinate, object-count and persistence limits are checked; refused or partially applied native movements roll back together. Changing selection removes an unavailable reference/anchor from the controls.

## Simplifying overlaps

1. Select overlapping closed objects at the same level. Choose **Object → Shaping → Simplify overlaps** or the Simplify button on the Pick property bar. Even a closed outline without a fill cuts a solid area.
2. Choose **Front objects** to keep the shared area on the front object, or **Back objects** to reverse the priority. The stack determines the order regardless of which object you selected first.
3. Preview the cuts. The dashed outlines show the originals. Use **Inspect result** to check individual contours and holes, then **All remaining objects** to see them together. Trimmed pieces keep their own style and production layer. Unchanged objects keep their original geometry.
4. Check the names under **Fully covered**. Apply requires explicit confirmation before removing those objects. If the result would remove the wrong piece, change the priority or stacking order and preview again. Undo restores the whole operation.

## Compound curves and cutting direction

**Object → Combine** (Ctrl/Command+L in the idle canvas) replaces selected supported shapes with one compound curve. **Break apart** (Ctrl/Command+K) separates a compound into individual contour objects. The same buttons appear in Edit curves & shapes. Some browsers reserve Ctrl/Command+L or K; the Object menu and CAD buttons remain available. These commands are separate from Group/Ungroup and Weld: Combine retains every original path and cubic control; Weld computes a merged region. Even-odd nested paths become holes. Break apart also separates hole contours, which then act as independent solid regions if welded or offset separately.

Combine preserves a common fill rule, uses the last source's outline colour, and refuses a mixed selection of winding-based font outlines and even-odd CAD paths. Convert editable text to outlines first. Combining analytic circles/arcs uses the existing explicit 0.005 mm curve conversion. Existing Bézier controls are retained exactly. Both commands are one undo operation, retain physical coordinates through rotated parent groups, refuse bound/locked/read-only/protected sources, and obey the existing contour and allocation limits.

In the node editor, **Reverse contour direction** swaps incoming/outgoing handles and reverses traversal without moving the cut geometry. Closed contours keep their original seam. **Set node as start** rotates the node order of a closed contour to the chosen node, preserving all segments. Reversing a single font contour can change non-zero winding holes in subsequent shaping; review that result. These controls set geometry traversal only, not CAM lead-ins or machine cut order.

## Joining multiple curves

Select paths on the same level and production layer with a common fill rule. Open **Object → Shaping → Join multiple curves**. Start with a maximum gap of 0.1 mm and adjust within 0.001–1 mm. If an endpoint has more than one candidate, reduce the gap or select fewer paths. Closed outlines are kept, including closed subpaths in a compound that also contains a path being joined.

- **Add straight bridges** preserves the existing segments. **Merge at midpoint** moves each endpoint by half the gap and can change the curve near the join.
- Leave **Close matching loops** on for closed cut paths. Turn it off to keep a seam open.
- Preview the largest gap, joins, closed and open contours and unmatched paths. Applying replaces the matched objects with one editable Bézier curve using the first matched object's appearance. Arcs convert at 0.005 mm tolerance. Isolated objects stay in place.

## Joining, breaking and changing segments

**Object → Join open curves** opens the connection review in Edit curves & shapes. Select two supported open curves, or one compound containing exactly two open contours. Closed contours and mixed font/even-odd fill rules are refused. The endpoint selector offers the nearest pair or an explicit start/end combination in source selection order. Preview reports the actual endpoint gap in millimetres, independently of document display units and scale.

- **Add straight bridge** retains every original cubic segment. It adds a straight connection between the chosen endpoints; exactly coincident endpoints are merged without an extra zero-length segment.
- **Merge endpoints** requires a user-set maximum gap of 0.001–1 mm. Each endpoint moves to the midpoint by half the gap. Adjacent absolute control points stay fixed; the two neighbouring curves can change within that endpoint movement. Gaps above tolerance are refused.

Applying replaces the source objects in one undo operation. Selection/document/input changes invalidate the preview; locked, read-only, bound and protected form objects cannot be replaced. Source arcs use the existing 0.005 mm cubic conversion and disclose it. The output is always an open curve; joining does not auto-close coincident outer endpoints or generate CAM lead-ins.

The F10 node editor separates **Segment editing** from **Contour editing**. **Break curve at node** opens a closed contour at the chosen node while retaining its closing cubic, or splits an open contour at an interior node into two paths within the same object. Use Break apart for independent objects, or Join to reconnect the two paths. This adds one node and obeys the existing node/contour limits.

Closing a broken contour merges its exactly coincident seam endpoints and retains the incoming/outgoing cubic controls, without adding a zero-length closing segment. Merely nearby endpoints are not snapped. Closing other open contours adds a closing segment; it does not apply the Join merge tolerance.

**To straight segment** removes only the outgoing/incoming controls of the selected segment; adjacent segments retain their controls. **To Bézier segment** adds one-third/two-thirds controls to a straight segment, preserving its line geometry and making its handles draggable. It does not straighten an existing Bézier curve. For an open contour, the last node has no outgoing segment. Node operations are undoable and respect locks/read-only state.

## Knife

Draw a straight two-point line across the artwork. Select the artwork, then Shift-select the line and open **Object → Knife**. Both objects must be in the same group, frame or page. **Swap roles** changes which object is cut. **Preview** marks the crossings and shows the resulting contours before any changes.

The Knife splits one unfilled open path at every crossing within the finite knife line. Closed artwork, including concave and compound objects with holes, requires the blade to span every crossing on its line. The result has one editable object on each side. Each can contain multiple closed contours. Seams follow the intervals inside the artwork, leaving gaps through holes and between disjoint contours. Bézier spans are subdivided in place and straight segments stay straight. The pieces keep the source paint and stacking position. Dash patterns restart on each piece. By default **Apply** removes the knife line and replaces the source with the pieces in one undo step. Clear **Remove knife line after cutting** to reuse the line.

Convert native shapes to curves first. For closed artwork, coincident crossings, tangencies on the blade and overlapping edges are rejected. A nonzero compound must alternate between filled and empty intervals along the cut. Use Weld to resolve overlapping filled contours or correct the direction of a hole if necessary. Open objects with a fill and mixed open/closed compounds are rejected. Both sides of a closed cut include copies of the shared edges. Move the pieces apart or enable **Cut shared edges once** in DXF export.

## Operator flow

1. Open **Layout → Document units & scale**, or the **CAD** docker. Select mm, cm, m or inches; set drawing scale and decimal places, then **Apply settings**. An old drawing stays in pixels until explicitly configured.
2. Use **Exact geometry** to create a rectangle, ellipse, circle, line by length and angle, circular or elliptical arc, or a polyline or polygon from X,Y coordinates. Rectangles and ellipses use their lower-left position before rotation. Circles and arcs use their centre. Positive angles are counterclockwise. For an elliptical arc, enter both local radii, rotation, and the start and end parameters in degrees. To run from 330° through 0° to 50°, enter 330° and 410°. The **Selected arc** section lets you revise those values. Node editing also gives you endpoint handles and a middle handle that scales both radii together.
3. Use **CAD polyline** in the toolbox for click-by-click contours. Enter or double-click finishes an open path; clicking the first vertex closes it. Shift constrains the next segment to 45-degree increments, Backspace removes a vertex, Escape cancels the entire new path. Snap uses the targets enabled in **Snap options**; Ctrl temporarily reverses the Snap preference. Intersections include straight segments crossing original cubic Bézier outlines, including tangent contacts and endpoints, without extending either shape. Cubic Bézier intersections with circles, ellipses and circular arcs are also supported. Isolated Bézier/Bézier intersections and tangent contacts are supported, with coincident or partly overlapping pairs omitted. Ellipse pairs and ellipse/arc pairs use exact conic geometry and respect the visible arc sweep. Shift's angle constraint takes priority. Each path is one undo step.
4. Pick an object and use the property bar's nine reference points, X/Y, width/height, rotation and **Keep proportions**. X increases right and Y increases up. Width/height refer to the object's local geometry; horizontal/vertical dimension annotations measure its page-axis extents. Arcs and dimensions resize proportionally. Arrow keys nudge by the saved physical distance. Shift multiplies by the super-nudge factor and Ctrl/Command divides by the micro-nudge factor. Both default to ten. These shortcuts operate only in the idle drawing viewport, not inside form fields.
   Use **Transformations → Scale / size** for unequal page-axis sizing of an arc or rotated CAD ellipse. Skew and unequal sizing keep the conic editable and update linked angles. Scale or skew a copy when the circular original has a linked radius or diameter.
5. In **Selected path vertices**, edit precise X,Y pairs or open/close the contour. Native straight lines can be converted to editable contours; the conversion replaces the original in one undo step, avoiding duplicated cut paths. Lines with bindings to other objects are refused. Use **Selected arc** to edit centre, radius and angles.
6. In the **Measure** docker or **Measure & calibrate**, select drawing geometry and choose **Add dimension**. Horizontal and vertical dimensions use physical page-axis extents. Aligned dimensions use the first and last vertices of a single CAD path, or the page-bounds diagonal of other selections. **Link to geometry** is enabled by default. The link follows the originally selected shapes even when their group moves or rotates. Drag the annotation's offset handle to position the measurement away from the part. The two-point dimension tool and existing saved annotations remain manual.

   For overall measurements, choose **Dimension sides** and **Add width and height**. Choose any corner for a pair or **All four sides** for two pairs. **Gap from edge** uses drawing units. Leave it empty to use the page default. Linked annotations track their own edge when a part moves or changes size. One undo removes the set.

   Deleting a linked object, moving it to another page, or changing the vertex count or closure of an aligned CAD path displays **Dimension reference missing** in place of the number. Undo restores the reference when the source returns. To reconnect, select the dimension and the new source geometry together, choose the direction, then select **Relink selected dimension**. **Detach dimension** freezes the current valid measurement as a manual annotation. DXF reviews list dimensions under omitted annotation objects. Copied annotations retain their source IDs. Relink the copy after duplicating a part to measure the new geometry.

   Choose **Radius** or **Diameter** when one circle or circular arc is selected. Radius measures from the centre to the circumference. Diameter spans the generating circle of an arc, including its opposite side. The leader follows the midpoint of the arc's current sweep. A circle reshaped into an ellipse shows **Dimension reference missing** until it becomes circular again or the annotation is relinked. Detaching keeps the captured value and the R or Ø label.

   **Angular** measures the sweep of one arc, the middle corner of an open path with three vertices, or the angle between two straight edges with a common endpoint. Arc dimensions show the actual sweep, including reflex angles. Drag the offset handle to move the angle marking. Detaching captures the current angle.
7. For an existing drawing, select a known object and calibrate using its local width or height. Calibration changes the document's physical scale without moving objects. **Origin at selection lower left** changes the coordinate origin without moving geometry.
8. Use **CAD Bézier**: click to add a corner, drag from the new node to create symmetric handles, Shift constrains handle direction to 45 degrees. Enter/double-click finishes, the first node closes, Backspace removes a node, Escape cancels the gesture. **F10** opens the shared node editor. Choose a contour/node, edit physical X/Y and incoming/outgoing handle vectors, switch corner/smooth/symmetric modes, split a segment exactly, remove nodes, or open/close a contour. Smooth/symmetric numeric edits align to the outgoing handle. Direct handles are shown for compounds of up to 128 nodes; larger compounds use the indexed editor. **Convert selected geometry to curves** replaces supported lines/polygons/ellipses/arcs in one undo step; circular geometry uses a 0.005 mm approximation only when explicitly converted.
9. **Text to outlines** creates real font contours, including counters, using bundled fonts or a local TTF/OTF/WOFF/WOFF2 file. New text has physical outline height and lower-left coordinates. **Ctrl/Command+Q** opens conversion review for selected text, retaining its current bundled font and layout. Review spacing and wrapping before replacing text; browser text layout can differ from font shaping. Retaining source text is the default. The resulting curves persist independently of the font; editable source text and font files are not needed for later DXF output.
10. In **Weld, trim, intersect & offset**, select closed objects. Weld unions their regions, Intersect keeps their common region, and Trim subtracts the cutters from the chosen target. A positive offset expands a closed contour and a negative offset shrinks it. Offsetting a single native CAD circle preserves its centre and produces a DXF CIRCLE. For an open circular arc the sign follows the direction of travel, so a positive offset moves inward and the result remains a DXF ARC. Offsets that collapse the radius are rejected. Other closed offsets use polygonal contours with a physical tolerance (0.001–1 mm, default 0.01) and round, miter or square joins. Check the preview and source removal counts before applying. Retaining sources can create overlapping cut paths.
11. **Import CAD · DXF** reads supported ASCII or binary files locally, reviews units, physical size and unsupported entities, then applies one undoable import. A unitless or unknown-unit file requires an explicit source unit. Keep source coordinates or align the drawing’s lower-left to the document origin. Review and acknowledge any omissions. Editing the document or import inputs invalidates the preview. Use the vector import for supported EPS, PDF or CDR artwork. Convert DWG to DXF before importing editable geometry.
12. Open **DXF export**, choose selected objects or the entire page, select exact SPLINE or flattened Bézier polylines, and **Review export**. Flattened output has an explicit 0.001–1 mm tolerance for downstream software that cannot read SPLINE; circles/ellipses/arcs retain their own analytic DXF types. Check the entity count, open/closed contour counts, physical extents and omissions. Any omitted objects require explicit acknowledgment before download. An empty export is blocked. Editing the drawing, selection or settings invalidates the report until reviewed again.
    Native elliptical spans use the DXF ELLIPSE entity with an open parameter range. Export review and preflight count them as open, and the cut estimate integrates only the exported span. DXF arcs and ellipses keep editable geometry through nonuniform scales, mirrored blocks, nested transforms and XY, XZ or YZ projections with two nonzero axes. For edge-on projections the import review flags the resulting curve approximation. Offsetting an elliptical arc uses the existing tolerance-based open curve offset.

## Repeating a move, rotation or layout

- **Ctrl+D** makes a copy using the page offset. **Numpad +** starts a copy in place. Move the copy, rotate it around a custom Pick pivot, or do both. Press **Ctrl+D** again to continue the same move and turn. Each press selects the new artwork and adds one undo step.
- For a circular row of fixings, start with **Numpad +**, place the pivot at the circle centre, rotate the copy by 30°, then press **Ctrl+D** for each additional fixing. Stop before the copy overlaps the first fixing.
- Keep the copies selected and move them together. Editing individual positions, styling, group contents or dimensions breaks the shared pattern. Applying a page offset resets the repeat. A rotated repeat needs unbound, unclipped artwork that supports rotation. Order forms, their contents and groups containing them are protected.
- **Ctrl+R** repeats the last successful Arrange docker operation on the current selection on the same page. It recalculates the placement using current sizes. Exact gaps retain their physical distance when display units change. An explicitly named anchor must still be selected. A last-selected reference uses the new selection order.
- Finish the current drawing or pointer gesture and leave Shape mode before using the object copy or repeat shortcuts.

### Staggering and turning copies

Open **Effects → Step and repeat**. In a manual grid or **Fit to sheet**, stagger alternate rows or columns by a percentage of the pitch or an **Exact distance** in the document units. The shift must be positive and smaller than the pitch in that direction.

Use **Rotate 180°** to turn alternate rows, alternate columns or a checkerboard pattern. A down arrow marks each rotated cell in the preview. In a 2 × 2 checkerboard the second and third cells turn. The entire selection turns around each cell centre, keeping the parts of a sign together. Check the preview and count before applying, especially for directional material. Undo reverses the layout in one step.

### Fitting repeated artwork to a sheet

Set the physical page size and select the artwork. Open **Effects → Step and repeat → Fit to sheet**. **Keep original in place** starts at the current selection. To reposition the whole grid, choose one of the nine sheet alignment positions. Set the margin, horizontal and vertical gaps, directions and optional stagger. The alignment uses only the cells that fit after stagger and capacity limits.

Review **Move original by** before applying. Positive Y moves up. The original moves to the first cell together with the copies in one undo step. Anchored repeats reject protected, bound or clipped artwork. The preview checks the sheet margins and available space for the pattern. Check for overlaps with other artwork separately.

## Guide layouts

Open **Guidelines → Margins, columns and rows**. Fit the layout to the physical page or the selected artwork. Enter one linked margin or clear the link and set each side separately. Enter the number of columns and rows, then set the two gutter widths in document units.

Choose **Fit whole cells of fixed size** to preserve a part's dimensions and fit as many complete rows and columns as possible. On a physical page, **Use selected artwork size** copies the selection's dimensions. Choose one of nine alignment positions for any remaining space. Place guides along edges, through centres for mounting holes, or both. The preview shows the occupied size, cell size, pitch, and number of new and existing lines. Zero-width gutters share a boundary. Existing coincident guides count even when hidden. If the cells collapse or the layout exceeds the available guides, adjust the values before adding it. One undo removes the newly added lines together and preserves the artwork.

On the physical page, choose **Cell edges** to draw the preview as editable paths. **Draw shared grid lines** makes each shared edge a single cut. **Draw separate closed cells** appears when gaps separate every adjacent pair. The drawing action leaves guidelines and existing artwork in place. Check for overlap with artwork before cutting. For centre guides, mixed touching and separated edges, or layouts beyond the [Graph Paper limits](unified-drawing-workspace.md#graph-paper), use **Add layout guides**.

## Snapping at guide crossings

Enable **Objects**, **Guidelines** and **Intersections** to snap at the crossing of a guide and a finite line, curve or arc. The guide extends indefinitely. The artwork ends at its actual endpoints. Hidden and locked guides remain snap targets under the page's guideline settings. Dragging an angled guide's pivot can acquire a crossing without shifting the guide. Hold **Q** to bypass snapping.

When dragging with **Pick** toward an angled guide, the contact targets follow the outermost points of supported curves, arcs, ellipses and rotated artwork. You can also snap the selection centre. For a group, the outermost point can belong to any child. Unsupported geometry or a selection that exhausts the projection budget uses the selection box. Hold **Shift** to constrain the move to one axis.

## Node and segment inspection

With a curve selected, choose **F10 → Add nodes**. Hover to see the targeted edge and the projected coordinates, then click or tap to insert a node. Hold **Shift** or turn on **Midpoint** for half the measured edge length. Each tap is a separate undo step. **Done** or **Esc** returns to the Shape tool with the last added node selected.

For repeated cuts, select both endpoints of each required edge, or just one node for its outgoing edge. Set **Parts** and press **Enter** to divide each selected segment into equal lengths, including closing edges and holes. The new anchors are selected together. One undo restores every segment. On a Bézier, measured halves can differ from a split at parameter 0.5.

In **F10 → Select nodes**, choose the active contour, open endpoints, or all corner, smooth or symmetric nodes on the current curve. Counts include subpaths and holes. The last picked node stays active if it matches. **Invert selection** swaps selected and unselected nodes across the whole object. **Clear** keeps the object selected. Pick a node on the page or in the inspector to resume editing.

Select one or more Bézier nodes with **F10**, then choose **Corner**, **Smooth** or **Symmetric** in the property bar. A short underline marks a mode used by only part of the selection. One undo restores every affected node, including nodes in separate contours of the same object.

**Corner** lets the two handles move independently. **Smooth** keeps the opposite handle's length. **Symmetric** mirrors the edited handle, including when you collapse it onto the anchor. To preserve an adjacent straight edge, Symmetric is unavailable when mirroring would bend that edge. Use **To Bézier segment** on the edge first if you intend to curve it.

**F10 → Bézier nodes** follows a node or control handle clicked on the canvas. A ring and `contour:node` label identify the current node and a highlight marks its outgoing segment. The contour/node selectors work in both directions, including compounds above the 128-node direct-handle limit. Collapsed control handles no longer cover the anchor; use **To Bézier segment** or numeric handle offsets to add controls to a straight segment. Inspection state is editor-local and is neither saved nor exported.

**Shape / nodes (F10)** switches Bézier shapes from their bounding-box resize/rotation targets to node handles, avoiding overlapping hit targets at corners. **Select / move (V)** or Escape returns to normal object selection. Focusing the numeric node editor also enables node inspection. Normal object selection hides the control guides.

For a straight outgoing segment, **Segment length / Direction → Move segment end** fixes the selected node and moves the next node in document units, including inside rotated groups. Positive angles turn counterclockwise: 0° right, 90° up. The next node's relative controls move with it, so its adjoining segment changes too. The closing segment moves the first node. Enter in these fields applies the segment edit; each change is one undo step.

Use **Divide by** on the active node's outgoing segment. **Percentage (t)** accepts a value strictly between 0 and 100. On a straight edge this is the fraction of its length. On a Bézier curve it sets the subdivision parameter, so 50% may be off centre by distance.

For a measured midpoint, choose **Equal lengths** and enter **2**. The inspector shows the segment length and length of each part. **Distance from start** measures from the active node, and **Distance from end** measures back from the next node. On a closed contour the last node leads to the first. Distances use the current drawing scale and units. Enter applies the operation in one undo step and selects all inserted nodes. A split preserves the path and can change a symmetric endpoint to smooth when its handles become unequal.

## Transforming part of a curve

In **F10**, select nodes on one or more contours of a single curve. Open **Transform and align nodes** and choose rotation, scaling or mirroring. The pivot can be the centre of the selected anchors' bounds or the last selected node. The cross in the preview marks that pivot. Positive angles rotate counterclockwise. Unlock the scale ratio to stretch in just one page axis.

The selected handles transform with their anchors, including inside rotated groups. Neighbouring segments can change as a result. Other nodes keep their positions and handle offsets. Check the preview and apply. Changing the selection, the active node or the drawing requires reviewing again.

### Straightening and spacing nodes

In **F10 → Transform and align nodes**, select at least three nodes. Pick the first fixed node, then the interior nodes in order, then the last fixed node. **Project onto a line** moves each interior node perpendicularly onto the line through the fixed nodes, which can extend beyond them. **Space evenly along a line** places the interior nodes in selection order between the endpoints. The preview identifies the two fixed nodes and shows the line. Handles move with their nodes and keep their offsets, so curved segments can stay curved. Coincident nodes on that line or a straight edge that doubles back can block the edit.

## Selected-node fillets and chamfers

Select several nodes on one object with **F10** and open **Fillet / chamfer** on the property bar. The **Selected nodes** scope edits just those corners, including selections across contours. Check **All selected corners**, then use **Inspect corner** or the arrow buttons to see individual cuts. Changing the selection, its order, the settings or the drawing requires a fresh preview. Every corner must be eligible, with enough length for both cuts on each shared edge. If any cut fails the checks, the whole edit is cancelled. Apply selects the new incoming tangent nodes. One undo restores every corner.

In **Shape / nodes (F10)** choose a corner, then **Fillet / chamfer this node…**. The corner panel switches to **Selected node** and displays its `contour:node` target. Enter the radius, or the equal setback along each adjoining edge, in the current document unit. Unit changes preserve the physical amount. Preview shows a close-up: dashed grey is the original, blue is the result. Reported bounds describe the complete object. Changing the amount, mode, selected node, document or selection invalidates the review.

The selected corner must join two straight segments. Open-path interior nodes, convex and concave vertices, closed seams and compound contours are supported; distant Bézier segments remain unchanged. Applying edits the same object in place, retaining its group, rotation, opacity, paint, name, fill rule and contour order, in one undo step. Existing fillets survive subsequent edits at other eligible corners. The incoming tangent node becomes the active node after application.

Circular fillets use tangent cubic Bézier segments with a maximum nominal radial deviation of **0.005 mm**, disclosed in review. Segment count increases for large radii and sharp turns. Oversized radii/setbacks are rejected without clamping. The entire corner edit triangle must be clear of other segments in the same compound; bounded flattening includes a clearance margin for curved neighbours. This conservative check can reject a close feature even when the final arc alone might fit. Separate objects are not collision-checked.

Endpoints, straight-through/reversing nodes, curved adjacent segments, bound objects, clips, gradients and raster fills remain unsupported for this operation. Locks, read-only state, protected order-form ancestry, node limits and the save budget block mutation. **All corners** retains the existing convex closed polygon operation; it does not apply the selected-node workflow to every vertex of a concave or curved contour.

## Units and accuracy

Settings are stored in the current page's `meta.omsCad` (`version: 1`). At scale 1:1, 96 document pixels represent 25.4 mm. At scale 1:N, one document pixel represents `25.4 / 96 × N` mm. Screen DPI, zoom and PNG export settings do not enter this conversion. Changing the display unit preserves physical geometry and nudge distance; changing scale deliberately recalibrates physical size. Display precision does not round the stored geometry or DXF.

CAD rectangles/paths and ellipses use custom geometry so small parts are not clamped to native drawing shapes' one-pixel minimum. Numeric edits that cannot represent the requested size roll back rather than report a different dimension as success. Arc, ellipse and Bézier measurement bounds are analytic. Native selection envelopes for asymmetric paths/arcs/curves are rectangular to keep rotated flips and group scaling stable; physical dimension annotations and DXF extents use the actual geometry.

`cad-transforms.ts` corrects tldraw 2.4's unaligned mirror rotation for CAD shapes inside rotated parents, including selection-handle mirrors. It retains native resize/history and is removed on editor cleanup. Recheck its nested-parent regression when upgrading tldraw.

## DXF contract

The DXF export review includes a cut preview from the geometry written to the file, including the selected curve mode and shared cuts. Use **Preview layer** to isolate a cutting layer. The review shows the estimated cut length in millimetres for the file and each cutting layer. Shared edges count once when merging is enabled. The totals measure DXF geometry before any machine-specific tool compensation or travel. The preview and lengths reflect the reviewed drawing, scope and export options. If a dense drawing reaches the DXF export or shared-edge comparison limit, select a smaller set of parts and run the review again.

In **Objects → Production layers**, assign geometry to Cut, Engrave, Bend or another named layer. Print, Reference and Annotation start excluded. Add, rename or remove layers for the sheet. The layer list shows member counts, including protected objects. Removing a populated layer requires choosing a destination layer or leaving its objects unassigned. Undo restores the layer, its policies and its assignments. Select **Production layers** under **Cutting layers** in DXF review to export all enabled layers or just one. The drawing scope still applies. The review breaks down exclusions into unassigned objects, layers excluded from DXF and other enabled layers outside a single-layer export. **Preserve object colors (R2004)** keeps exact RGB on individual cutting paths within each named layer. Shared cuts are combined within the same production layer and, when preserving colors, within the same color. Saved order attachments retain the selected layer scope, filtered object count and RGB option.

Use **Show layer** to control canvas visibility and **Lock layer** to protect geometry during edits. Showing and unlocking a layer restores each object's previous opacity and individual lock. Groups and frames containing protected members are held in place until those members are available for editing again. **Select layer objects** selects visible, editable members in one action. **Include in DXF** remains a separate control, so hidden geometry on an enabled layer still appears in the exact DXF preview and export.

In **Production check**, the **Shared straight cut** finding reports the length of each shared section. **Locate** selects all objects on that section, zooms to the cut, and marks its two endpoints on the canvas. The marker clears when the check changes or closes. The summary counts shared sections and duplicate passes. The check uses straight spans from exportable closed contours and includes overlaps across colors. When exporting by color, DXF merges cuts only within the same color.

Enable **Check between contours** to find isolated crossings and contacts between distinct cut paths, including contours within one compound. **Locate** selects the two source objects and marks the contact on the drawing. The check uses finite straight segments, original cubic spans and the visible sweep of analytic arcs. Shared straight sections and identical paths have their own findings. For crowded drawings, the report indicates when the comparison limit is reached.

Enable **Check endpoint gaps** to find small gaps between open cut paths and near-closed ends of a single contour. Use **Locate** to show both endpoints. **Review join** selects the source objects and opens batch join with the configured tolerance for pairs with a single match. Preview and apply the join, then run Production check again on the repaired geometry. A saved DXF review includes the gap count, tolerance and any scan limit.

**Optimise cut order** verifies containment using the actual boundaries of the emitted paths. It places engravings and scores first, then holes before the closed outlines that contain them. A separate part in the notch of a concave outline stays independent. The preview shows travel in the emitted order. If the nesting check exhausts its budget, export review warns that the file retains its original entity order.

**Open DXF export** carries over the checked objects, including a captured selection after **Locate** changes the canvas selection. The export scope is shown as **Production check scope**. Review the export with the options you intend to use before downloading or saving it into a production pocket. A drawing edit requires a new Production check to reuse its scope.

**Cut shared edges once** writes one line over each overlapping section of straight spans from distinct closed contours. A long edge can share sections with several shorter edges. Shared lines break at the overlap junctions, and unshared sections stay in their original outlines. Line matching uses fixed model-space roundoff tolerances independent of curve flattening. Point contacts, open source paths and exact Bézier spans with control handles stay as drawn. With color layers, each color is matched separately. The shared lines go on `OMS_SHARED` or `OMS_SHARED_<RGB>`, and remaining runs of affected outlines are exported as open paths. Review counts shared sections and duplicate passes removed across those sections. Leave the option off when the receiving CAM workflow needs individual closed contours.

DXF is ASCII R2000 (`AC1015`), with `$INSUNITS = 4` (millimetres), Cartesian Y-up coordinates, and full-size model-space geometry. Export has no view padding or zoom scaling. A 1,200 × 600 mm rectangle at drawing scale 1:10 exports as 1,200 × 600 mm; choosing inches for display does not change that result.

| OMS geometry | DXF entity |
| --- | --- |
| Two-point open CAD path or native straight line | `LINE` |
| Multi-point open/closed CAD contour or supported native polygon | `LWPOLYLINE`, with the closed flag when appropriate |
| Circle | `CIRCLE` |
| Ellipse, including rotation | `ELLIPSE` with exact major axis and axis ratio |
| Circular arc | `ARC` with counterclockwise start/end angles |
| Bézier contour / outlined glyph | Exact degree-3 `SPLINE` with a clamped knot vector; optional tolerance-bounded `LWPOLYLINE` |

Closed contours are on `OMS_CLOSED`; open paths/arcs are on `OMS_OPEN`. These are geometry classifications, not machine cutting instructions or toolpath ordering. Groups are expanded to their contents.

Editable text, notes, dimension annotations, native freehand/spline curves, arrows, document/image viewers and order forms are not cut geometry and appear in the omission report. A native polygon containing text is also omitted. Clipped frame content is conservatively refused rather than exporting unseen geometry. Convert editable text to outlines for cut output. OMS Bézier shapes export exactly by default; approximation is an explicit export option. Circles, ellipses and arcs remain analytic.

Limits: 2–256 vertices per simple CAD path, at least three for closed paths; Bézier compounds and operation/import previews allow up to 512 contours / 4,096 nodes, with at least two nodes per contour; up to 500 text characters / 20 lines, 8 MiB font or DXF files; finite local/page coordinates within the editor's one-million-coordinate range; drawing scale 0.001–10,000; export up to 4,000 entities, 100,000 total vertices and 16 MB. Degenerate contours and non-finite geometry are refused. Weld/trim/intersect/offset normalize closed regions with even-odd holes per ordinary compound, non-zero winding for font outlines (so overlapping glyphs stay solid), and non-zero union across objects. Clipper uses a 0.0001 mm integer grid with bounded curve subdivision; this is included in the tolerance budget. CAD import is limited to 4,000 expanded entity visits / 2,000 resulting objects and the preview node budget. Nesting, automatic toolpath compensation and machine-specific lead-ins are not generated.

## DXF import coverage

Enable **Preserve DXF layers** in the import panel to assign geometry to production layers. The preview lists source names and object counts, the destination layers, and any visibility, lock or export restrictions that will apply. Automatic mapping reuses matching OMS layer names and creates layers for new names up to the 32-layer canvas limit. Use **Destination layer** beside a source name to select an existing layer or keep its geometry unassigned. Mapping updates the preview without rereading the file. Top-level geometry on DXF layer `0` stays unassigned. Block contents on layer `0` inherit their insert layer. One Undo removes the import and the layers it created.

See the [vector exchange support matrix](canvas-vector-exchange.md#supported-exchange-and-explicit-limits) for DXF, EPS, PDF and CDR. The review distinguishes native analytic geometry, reconstructed or approximated curves, and unsupported entities. Unitless files require an explicit source unit before editable import. To treat nested outlines as one part, use **Combine** before offsetting so hole contours remain holes.

## Verification and remaining work

Start operator acceptance with [the test sequence](canvas-acceptance.md) and the committed [production reference DXF](../../tests/fixtures/cad/production-reference.dxf). The round-trip regression imports that file at mm 1:1, mm 1:10 and inch display 1:10, saves through the order snapshot preparation and native serialized tldraw store, then independently compares every exported entity's geometry. It checks seven entities, four closed/three open contours and 1220 × 600 mm overall extents. This complements the independent ezdxf audit; it does not validate a physical machine.

The CAD unit suite exercises the native schema store round trip and native resize/mirror implementations, including rotated parents, unit conversion, calibration, reference points, exact small geometry, endpoint snapping, drawing history, permissions, mixed-case native point ordering and DXF omission/limit handling. Join tests check all endpoint orientations, transformed control points, physical gap limits, exact break/rejoin round trips, open-seam DXF output and protected mutations. Compound tests independently parse DXF before and after splitting, compare cubic controls under rotated parents, and check traversal reversal, closed seams, undo and rejected mutations. Browser cases are provided for both hosts: task draft retention, compound operations, break/join previews, interactive contours, physical unit changes, text outlines, node splitting, import/offset previews, DXF downloads and stale-review guards. They have not run successfully in this hosted environment.

```sh
node packages/vitest/bin.js tests/unit/cad-drawing.test.ts tests/unit/cad-advanced.test.ts tests/unit/cad-compound.test.ts tests/unit/cad-join.test.ts
node packages/vitest/bin.js tests/unit/cad-precision-entry.test.ts
node packages/vitest/bin.js tests/unit/cad-simplify.test.ts tests/unit/cad-join-batch.test.ts tests/unit/drawing-swap.test.ts tests/unit/drawing-repeat-grid.test.ts
node packages/vitest/bin.js tests/unit/cad-contour-series.test.ts tests/unit/cad-bolt-circle.test.ts tests/unit/cad-spiral.test.ts tests/unit/drawing-replace-colour.test.ts
node packages/vitest/bin.js tests/unit/cad-blend.test.ts tests/unit/cad-drill-row.test.ts tests/unit/drawing-pick-line.test.ts tests/unit/gradient-fill.test.ts
node packages/vitest/bin.js tests/unit/drawing-arrange.test.ts tests/unit/cad-circle-offset.test.ts tests/unit/cad-common-tangents.test.ts tests/unit/cad-midline.test.ts
node packages/vitest/bin.js tests/unit/cad-node-editing.test.ts
node packages/vitest/bin.js tests/unit/cad-node-corners.test.ts tests/unit/cad-node-transform.test.ts tests/unit/cad-node-arrange.test.ts
node packages/vitest/bin.js tests/unit/drawing-guide-layout.test.ts tests/unit/drawing-pick-quick-transform.test.ts
node packages/vitest/bin.js tests/unit/drawing-appearance.test.ts tests/unit/drawing-eyedropper.test.ts
node packages/vitest/bin.js tests/unit/drawing-radial.test.ts
npx playwright test --config tests/ui/playwright.drawing-workspace.config.ts
node --import tsx scripts/qa/export-cad-fixture.ts
# Optional independent QA dependency, not needed by OMS at runtime:
python -m pip install ezdxf==1.4.4
python scripts/qa/verify-cad-fixture.py
```

The independent ezdxf reader accepted the reference file with zero audit errors or repairs and verified its panel size, units, circle, rotated ellipse, arc, and open/closed cubic SPLINE evaluation. Unit tests also parse exported curves with the independent dxf-parser library, read real bundled WOFF2 glyphs (Latvian and Cyrillic), preserve counters, verify boolean areas and positive/negative offsets, and exercise import omissions, unit overrides, stale plans and native transformed handles. Browser execution in the hosted workspace remains blocked before page load by Chromium's `socket() Operation not permitted`; run the included cases locally. No production cutter/router or the team's actual downstream CAD/CAM application was available for validation.

Before retiring CorelDRAW for a production workflow, validate representative files with the receiving CAD/CAM application and machine. Use the [support matrix](canvas-vector-exchange.md#supported-exchange-and-explicit-limits) to select a format for editable artwork, proofing or cutting. The drawing still needs operator review after conversion, particularly for fonts, colours, approximated splines and omitted geometry.

References: [CorelDRAW drawing scale](https://product.corel.com/help/CorelDRAW/Documentation-Windows/CorelDRAW-en/CorelDRAW-Drawing-scale.html), [CorelDRAW object positioning](https://help.coreldraw.com/CorelDRAW/540111192/Documentation-Mac/CorelDRAW-en/CorelDRAW-Position-objects.html), [Autodesk DXF header variables](https://help.autodesk.com/cloudhelp/2026/ENU/AutoCAD-DXF/files/GUID-A85E8E67-27CD-4C59-BE61-4DC9FADBE74A.htm), [LWPOLYLINE](https://help.autodesk.com/cloudhelp/2020/ENU/AutoCAD-DXF/files/GUID-748FC305-F3F2-4F74-825A-61F04D757A50.htm), [ELLIPSE](https://help.autodesk.com/cloudhelp/2020/ENU/AutoCAD-DXF/files/GUID-107CB04F-AD4D-4D2F-8EC9-AC90888063AB.htm).

Runtime dependencies: pinned `fontkit@2.0.4` (lazy-loaded for local outlines) and `clipper-lib@6.4.2`; `dxf-parser@1.1.2` is a development-only independent reader. After pulling, run `npm ci`, the validation gates and the normal OMS rebuild/restart procedure. No DB migration or server AI configuration change is required.

Geometry references: [fontkit](https://github.com/foliojs/fontkit), [Clipper](https://sourceforge.net/p/jsclipper/wiki/documentation/), [Autodesk SPLINE](https://help.autodesk.com/cloudhelp/2023/ENU/AutoCAD-DXF/files/GUID-E1F884F8-AA90-4864-A215-3182D47A9C74.htm).

Compound workflow references: [CorelDRAW Combine objects](https://product.corel.com/help/CorelDRAW/540111137/Main/EN/Documentation/CorelDRAW-Combine-objects.html), [CorelDRAW shortcut reference](https://product.corel.com/help/CorelDRAW/540111137/Main/EN/Quick-Reference-Card/CorelDRAW-Graphics-Suite-2020-shortcuts.pdf).

## Order attachment previews and production pockets

DXF attachments have a drawing preview in the new-order form and canvas document cards. Previewing does not import editable geometry or replace the original file. Previews accept bounded ASCII DXF up to 8 MiB and show supported geometry with a notice for omitted entities. Unitless files remain previewable without claiming a physical size; editable CAD import still requires choosing source units. Flat legacy polylines with 3D flags and independently scaled block geometry are supported. Out-of-plane geometry and the other unsupported cases described above remain reported.

Choose Laser, CNC, Bender or Visuals beside a queued attachment before saving, or add files from the corresponding canvas pocket. Pocket lists use the canonical attachment list; saved canvas placement and new-file pocket assignments survive draft saving. Historical general attachments appear in Visuals unless their saved canvas document assigns another pocket. Existing named production frames remain compatible without a database migration. Downloads use the authenticated file endpoint and existing order-access policies, including for users who can read an order but cannot edit it. Failed list reads display a retry action without retaining download links from an earlier response.
