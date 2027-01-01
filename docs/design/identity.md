# The visual language of MuonHub

Approved by the maintainer on 2027-01-01 ([ADR-011](../decisions/adr/011-visual-identity-open-lab.md)). "Open Lab" is its working name.

**The idea.** MuonHub is an open laboratory: a serious scientific tool that anyone may enter. So it is clear, bright and precise, and what fills it is real
data. Colours and forms speak of trust, precision and research. Any piece of any page, with the logo covered, should still look like MuonHub.

![First screen of the landing](pages/landing/1-what.webp)

**How to read this.** What is written as a rule holds on every screen. Composition, graphics and how bold a page is are decided for each page. The approved
prototype, [`landing-directions/open-lab/`](landing-directions/open-lab/), is the reference when the words here are not enough.

## 1. The ground: sheets of light

**This is the signature of MuonHub,** made for the landing. Behind the page lie four wide, slanted sheets of light, one over another, from near white to clear blue. Each has a
bright edge and throws a soft blue shadow on the one below.

What it does, and what must survive any change to it:

- **Depth without objects.** The eye reads planes at different distances. No particles, circles of colour or floating shapes behind the content.
- **One page, no cuts.** The ground is one and stays fixed while the content moves over it. Sections have no background colour of their own.
- **It gives way to the content.** It is strongest on the first screen and softens over the first screen of scroll. The left, where titles begin, stays almost white.
- **It is alive, not busy.** The sheets sway slowly; the nearer ones pass faster when the page is scrolled and move further when the pointer moves the light.
- **The gradient belongs to the form.** The colour runs across the whole width of each sheet. A round stain of colour laid on top is not a gradient.

How it is made ([`ground.js`](landing-directions/open-lab/ground.js), one WebGL2 shader, no library):

| Part | Value |
|---|---|
| Colours, from light to deep | `#f9fcff` · `#dfeefd` · `#99ccf8` · `#3c8be3`, blended smoothly |
| Slant | 0.42 rad, about 24° |
| Sheets | 4; each one further right starts deeper in colour |
| Bright edge | white light that fades inside the sheet, next to its edge |
| Shadow | the ground multiplied by blue, never by grey; weaker once the page is scrolled |
| Depth | speed of scroll 0.30 for the farthest sheet, 0.09 more for each nearer one |
| Grain | about 1.4 % of noise, so the gradients show no bands |
| Cost | drawn at 0.8 of the page's size, every second frame while nobody scrolls, never while the tab is hidden |
| Reduced motion | the sheets stay still and only follow the scroll |
| No WebGL2 | the page keeps its plain colour, `#eaf3fd` |

**On another page:** whether it fits is decided for that page, from its purpose. It may be whole, soft from the top, or absent, as in dense work where a calm plain ground serves better.
Where it is used, it is this same ground, not a copy with other colours.
A dark part is a rounded window on the ground (section 3), never a dark section from side to side. The footer is the one exception.

## 2. Colour

Two characteristic colours, and blue leads. They come from the relief of the Earth on the first screen: the sea and the mountains.

| Role | Value | Use |
|---|---|---|
| **Blue** | `#154a8c` | what has been recorded; links, main buttons, series of data |
| Clear blue | `#2f7fd6` | the lit end of gradients on buttons and bars |
| Deep blue | `#0b2a55`, `#06214f` | sky, map, footer, dark windows |
| **Copper** | `#a9521f` | the accent, in small amounts |
| Copper on dark | `#ffc9a3`, `#ffd2b4` | the same role over deep blue |
| Ink | `#0d2036` | titles and text |
| Ink for paragraphs | `#1f3853` | leads and explanations |
| Soft ink | `#42556c` | labels, notes, units |

**Copper marks what the reader should look at now:** the detection that arrives, the chosen step or point, the uncertainty of a figure, the place of the station, keyboard
focus. If a screen has much copper, it no longer marks anything. It is not a second brand colour for backgrounds or main buttons.

**Contrast, calculated from these pairs** (not yet measured on the page as drawn; WCAG AA asks 4.5 for text):

| | on white | on `#dfeefd` | on `#99ccf8` |
|---|---|---|---|
| Ink | 16.4 | 13.9 | 9.7 |
| Soft ink | 7.6 | 6.5 | 4.49 |
| Blue | 8.8 | 7.4 | 5.2 |
| Copper | 5.4 | 4.5 | **3.2** |

So copper and soft ink go on paper or on the lightest sheets only. White text on `#2f7fd6` gives 4.1: the lit end of a button must be a little deeper, or the text must not reach it.

Status colours (success, warning, error) are not chosen yet. They are needed for the application and do not count as characteristic colours.

## 3. Materials

Light comes from the upper right, always. It sets every gradient, rim and shadow.

| Material | Where | How |
|---|---|---|
| **Paper** | whatever is read or studied: charts, tables, text | white, 88 to 98 % opaque; radius 28 px; lit rim of 1.25 px; long soft blue shadow |
| **Glass** | only over something worth seeing through it: the Earth, the sky, the map, a photograph, the page under the bar | translucent, same rim, radius 28 to 30 px |
| **Window** | a dark scene: the sky, the map | deep blue, radius 36 px, a fine light line on the edge; it scrolls with its content |
| **Lens** | under the chosen item of a group | slides from one choice to the next (section 5) |

- **Glass is made in two ways.** Over the Earth, the shader itself bends and softens what is behind the panel. Over the bar and the dark windows, CSS does it: `backdrop-filter` with a blur of 14 to
  18 px. The class `.glass` alone does not blur.
- **Glass over plain ground is decoration:** use paper, or nothing.
- **Shadows are blue** (`#0b2a55` with transparency), never black or grey.
- **No measured frames:** no boxes with marks, rulers or graph paper around figures, bar or sections.

## 4. Type

One family, **Archivo** (variable, SIL OFL, served from our own site). Different kinds of text look different through width, weight and size, not through more families.

| Kind | Size | Weight · width |
|---|---|---|
| Title of the page | 2.5 to 5 rem, by window | 640 · 112 % |
| Title of a section | 2 to 3.6 rem | 640 · 112 % |
| Large figure | 3.6 to 4.2 rem | 600 · 108 % |
| Lead | 1.19 rem | 440 · 100 % |
| Text | 1.06 rem, line 1.5 | 440 · 100 % |
| Label, note | 0.875 rem at least | 440 to 560 |

- Figures are always tabular (`font-variant-numeric: tabular-nums`), so they do not jump when they change.
- A figure carries its uncertainty beside it, smaller and in copper, and its unit in words below: **146** ± 12, counts in one minute.
- Labels drawn inside charts are 13 px today; nothing else goes below 14 px.
- Titles say what the part is, in few words, without a colon.

## 5. Movement

Something moves because it happened, because the reader did it, or because it shows what the text says.

- **The page scrolls like any page.** Nothing takes the wheel, snaps to screens or pins a section. It is a website, not a deck.
- **Everything is visible from the first moment.** Nothing fades in from empty or is erased and drawn again. Panels rise 56 px as they enter, always whole and opaque, tied to the scroll.
- **Graphics transform.** 65,651 minutes gather into hours and days; the same points move. A cloud that disappears and a new one that appears is a fault.
- **The pointer moves the light,** slowly: rims, shadows, sheets. Objects do not rock with the pointer.
- **The lens** slides to what was chosen (0.42 to 0.5 s, a slight overshoot). It is the same in the menu, the steps and every selector.
- **Changes of state** take 0.2 to 0.4 s. Buttons rise 2 px and a light crosses them.
- **Scenes run only while seen.** One loop at most in a window, slow, and it does not compete with the text.
- **Reduced motion:** everything is still, complete and understandable.

Smooth is what the eye sees. A graphic that flickers, jumps or is drawn at a lower resolution while it moves is wrong even at 60 frames per second.

## 6. Data

- **Real first.** What is live comes from a detector. If it cannot be reached, the page shows recorded data and says the date. What is calculated or illustrative says so beside the figure.
- **The marks** ([`figure.js`](landing-directions/measurement/figure.js)): a filled dot with a bar is recorded, and the bar is its uncertainty; an open square is corrected; a dashed line is calculated or illustrative.
- **The frame is almost nothing:** a base line, a few faint levels, the labels. No box, no ticks.
- **The figure explains itself in the figure:** the band carries its meaning written on it, instead of a legend apart.
- **It answers:** pointing at a value, or the arrow keys, reads it; what was read can be downloaded.
- A gap breaks the line. An absent value is "—" or "not sent", never zero.
- A detector with one sensor counts charged particles and gamma rays. Its events are "detections" or "counts", never "muons"
  ([`THEORETICAL-FOUNDATION.md`](../science/THEORETICAL-FOUNDATION.md)).

## 7. Layout

- Content up to 96 rem wide; side margin 1 to 2.75 rem. Titles and panels share the same left edge through the whole page.
- The space between parts is 3.6 to 6.4 rem. A menu link lands with the whole part in view.
- **A graphic and its controls fit in one window,** tested at 1463 × 746 and 1463 × 690. Heights follow the window (`svh`) with a minimum.
- Radii: window 36, panel 28, button and selector 24, lens 20 px. Buttons are 46 px high, 40 in the bar and selectors.
- The bar floats, is always reachable and names the part being read. When the reading of the first screen leaves, the bar keeps it.

## 8. Words

The words on the landing are provisional. What holds for any text: understood at the first reading, short, said in the positive, said once. It talks to the person
who uses the page, never about how the system is made. MuonHub is international: Quito is its first station, not its subject.

## 9. From the previous language

| Replaced | By |
|---|---|
| Dark by default, near black | light ground; dark only in windows |
| Gold, cyan and violet | blue and copper |
| Geist Sans, and Geist Mono for every number | Archivo, tabular figures |
| Gradients only on the hero, subtle | the ground of sheets, where the page calls for it |
| Radius 6 to 12 px, border instead of shadow | radius 20 to 36 px, blue shadow and lit rim |
| Night sky of the Andes, globe of dots with a violet halo | the Earth in relief, lit by the Sun where it is now |

**Still in force:** contrast AA; text that is read at 16 px or more, labels and notes at 14; no emoji as icons (Lucide); every component with its states (hover, focus, disabled, loading, empty, error); reduced motion; units and
uncertainty on every chart; uPlot for charts of the application and Plotly only where needed, by weight (ADR-005).

## 10. Not decided

Nobody fills these in alone: they are designed, shown and approved.

- **The application** (dashboards, forms, administration). This language applies to it, but no screen has been designed with it. Starting point: paper on the soft ground, glass only in the bar, more
  density, hardly any movement.
- **Dark theme.** Required before release. Inverting the colours is not a design: the sheets need their own version at night.
- **Status colours,** and the palette for charts with more than two series.
- **Phones.** The landing adapts, but its menu does not show every link.
- **Spanish and Portuguese,** longer than English in titles and buttons.
- **Logo.** Today the name is only written in Archivo.

## 11. In the code

`packages/ui` and `apps/web` still contain the previous language. The prototype is not production code. When it is rebuilt:

- The values of sections 2 to 5 become tokens of `packages/ui`; pages use the tokens, never loose values.
- The ground, the materials, the lens, the large figure and the drawing of charts become shared components, so every page uses the same ones.
- **One value for each role.** The charts of the prototype use another copper (`#b05a26`), another soft ink (`#52647a`) and another live dot (`#d06a30`). The table of section 2 rules.
- Measure the contrast on the page as drawn, and fix the lit end of the main button.
- Test on a real phone, in Safari and Firefox, and with a screen reader: none of that has been done.
