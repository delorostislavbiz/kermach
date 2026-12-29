# pen.dev as a way to compare the drawing with the build: one trial

29.12.2026, on Windows. Two parts of the board "Project window 1.5.0, Termius Dark" against `Project/threeTabs` in the workbench at
1,200 by 900: the header (first the usual way, then pen.dev) and the line over the terminal (first pen.dev, then the usual way).
"The usual way" is `kermach.pen` read as text, the pictures, and the workbench in Playwright. Ukrainian: [`pen-dev.uk.md`](pen-dev.uk.md).

**Verdict: only in some cases.** Take pen.dev when you need the real size or place of something in the drawing that the file does not
give as a number, or a part that has no picture. Do not take its browser to measure the build. For everything else the usual way is enough.

## Setup

- A folder beside the clone with a copy of `kermach.pen`. The MCP tools of pen.dev were connected already.
- By hand Rostyslav started pen.dev and opened the copy. While the program is closed, its tools do not answer at all.
- The copy was not saved, so it is still byte for byte the file of the repository.

## What each way found

| Difference | Drawing | Build | Usual way | pen.dev |
|---|---|---|---|---|
| Header: height of a section's button | 36 px (padding 8, 12) | 30 px (padding 5, 13) | yes | yes |
| Header: from the word "Settings" to the window's buttons | 24 px | 19 px | yes | yes |
| Header: its height | 55 px | 54 px | yes, by adding up | yes, at once |
| Header: signs of the window's buttons | 14 px, quiet | 10 px, colour of the text | yes | yes |
| Line: side padding of "Layout" | 10 px | 8 px | yes | yes |
| Line: box of the arrow of "Layout" | 16 px, 6 px after the word | 12 px, 8 px after it | yes | yes |
| Line: colour of that arrow | quiet | colour of the text | yes | no |
| Line: width of the button "…" | 32 px | 34 px | yes | yes |

**Numbers alone mislead.** We set the box of the arrow to 16 px, and our arrow became much bigger than the drawn one: ours has no empty edge
inside its box. Only the two pictures side by side showed it.

The rest is the same, and pen.dev alone found nothing. The font differs on purpose. "Tasks", "Automations", "Panel" and the globe are not
in this `Case`, so neither way compared them.

## Time

From the first call to the last, without reading and writing. The header: the usual way 47 s, pen.dev 80 s. The line: pen.dev 53 s, the
usual way 4 s. In pen.dev most of it was waiting for pictures that did not come. The second way had it easier: it knew where to look.

## What worked and what did not

- **Reading the drawing worked well.** One call gives the place and size of every part after the layout, with the colours of the theme.
  The text of the file has only paddings and line heights, and one has to add them up.
- **The workbench opens in its browser**, and at first that gave a picture, the styles and the sizes of an element.
- **That browser was 720 px wide.** Below 1,200 px our window has other rules, so it said that a section has a padding of 9 px and not 13.
  Without a look at `innerWidth` this would have been a false difference.
- **It stopped.** After `Emulation.setDeviceMetricsOverride` to 1,200 by 900 the sizes were right, but the next two pictures did not come.
  From then on it only loaded pages and answered the rest with "A capture is already running". We do not know the cause and did not
  restart the program.
- **The styles of an element do not say `display: none`** and leave out a colour that is inherited. So the colour of the arrow was missed.
- **A picture of a part is not enlarged:** a line of 876 px came as 876 px. The pictures in the repository are 1.5 times the size.
