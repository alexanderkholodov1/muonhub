# The Open Laboratory

Round 4, second page. It is [`../figure/`](../figure/README.md), the skeleton the maintainer found the most complete and appropriate, with what it
lacked. Its drawing language, data and sources are described there and are used from there; nothing in `figure/` was changed.

**For whom:** people who know no physics, and physicists and researchers anywhere. **What it must say at first sight:** this is a scientific tool, open,
and it is measuring now. Drama that does not help to read a value has no place here.

## The narrative
Each screen answers the question the one before leaves open.

| Screen | What the visitor understands | What it leaves open |
| --- | --- | --- |
| An open laboratory for cosmic rays | What MuonHub is, and that it is measuring now | What is it counting? |
| From the sky to a number | How a cosmic ray becomes one row of data | What does the instrument show? |
| The detector, right now | Everything it writes down, on its own screen (v5) | Can I trust one number? |
| One minute is never exact | Every value has its uncertainty | How does it get better? |
| Count longer, see finer | Joining time, or detectors, brings chance down | What is that precision for? |
| A steady count sees through rock | A real change says something about the world | Is everything known? |
| A question open to you | The record holds something unexplained | Can I have the data? |
| Everything recorded stays open | Data, code and citation | What would my place add? |
| What would yours add? | Each place sees other cosmic rays | How do I join? |
| The next can be yours | The three steps | |

## How it is made
- **Light** (`sheet.js`): one field for the whole page, read through one ramp of colours, clear where the words are and deep on the right. It is a function
  of the height in the page, so it has no seams; the two dark sections at the end have their own fold. No colour is ever laid over another, and the pointer bends
  the field without adding any. Each section keeps its own finished picture, so scrolling waits for no script.
- **Paper:** everything that is read closely stands on white, over the light.
- **Room:** every section is as tall as the window under the bar, and its figure takes the room left.
- **Speed** (`seen.js`): nothing is drawn while the page goes by fast; the globe only when it turns; the detector's charts one at a time.
- **Calculated or invented, and said so:** the count inside the volcano and its opening. Its shape is Cotopaxi's.

`thread/`, a more theatrical page made the same day, was discarded before it was finished.
