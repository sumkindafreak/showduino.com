# Cue failure policy (Studio)

When a cue fails during a show — a node doesn't answer, a receipt
never arrives, a node goes offline — Studio and the P4 decide what
happens from the cue's **class**. There are three classes. The full
spec, including the wire protocol and the retry deduplication, lives
in the firmware repo at `docs/cue-failure-policy.md` and
`docs/pause-resume-protocol.md`.

## The three classes

| Class | Examples | If the cue fails |
| --- | --- | --- |
| **decorative** | Pixel effects, ambience bed, volume trims, log/test markers | Retried twice, then the failure is logged and **the show goes on**. A missing pixel receipt never aborts the show. |
| **production-critical** | Foreground audio (PLAY / LOOP / STOP), lamp cues, pixel BLACKOUT / OFF, stopping the ambience bed | Retried three times, then a **controlled stop** — outputs go to a safe state and the operator sees why. |
| **safety-critical** | Every MOSFET output, ESTOP pixels, emergency cues | **No retries at all** — the fail-safe runs immediately (all-off / ESTOP latch). Retrying could switch an output back on after the fail-safe switched it off. |

Retries are paced 500 ms apart. A retried cue runs exactly once even
if its acknowledgement was lost — every node remembers the sequence
numbers it has already run and just re-sends the acknowledgement.

## The `cueClass` field

Every clip in Studio carries a `cueClass`. New clips get the sensible
default for their type (pixel = decorative, audio = production,
MOSFET = safety, lamp = production), and older projects are migrated
to the same defaults, so existing productions behave exactly as they
always did.

You can raise a cue's class (for example, make one particular pixel
effect production-critical because a scene depends on it). You cannot
lower a safety cue: a MOSFET or ESTOP-pixel clip declared decorative
is refused by Studio validation and by the firmware compiler, because
that would dodge the fail-safe.

If a cue fails and its node goes offline, the classes also decide the
ESTOP rule: a safety node loss triggers the fail-safe at once, a
production loss counts toward the "3 consecutive aborts → ESTOP"
streak, and a decorative loss never counts and never aborts.

## What Studio does not retry

Studio does not retry the `SHOW:TL:*` timeline upload to the P4.
That upload path has no receiver-side deduplication, so retrying it
could stage a cue twice. Cue retries happen at the cue layer (P4 →
node), where every receiver deduplicates. The deploy module exposes
the per-command policy as `ShowduinoDeploy.retryPolicyForCommand()`
for anything that needs to ask what a cue's failure behaviour is.
