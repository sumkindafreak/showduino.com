# V1 bench acceptance checklist

All checks pending for the V1 candidate. Record firmware revisions, hardware, date, operator, evidence and pass/fail for each. Use safe test loads and an appropriate independent emergency-stop system; firmware checks are not a safety certification.

- [ ] Reassemble original handover, verify checksums and inventory source.
- [ ] Review differences against known working bench and repository versions.
- [ ] Compile all in-scope firmware with pinned dependencies; run Studio tests.
- [ ] Verify Director, Comms and P4 startup, connectivity and acknowledgements.
- [ ] Verify node discovery, identity, manual control and intended fail-safe states.
- [ ] Test emergency latch, output safe states, explicit reset and no automatic resume.
- [ ] Verify local audio and remote foreground effects; missing assets prevent unsafe or invalid starts.
- [ ] Export and load an approved Studio show; confirm cue count and integrity end to end.
- [ ] Run full scenario repeatedly with all in-scope nodes attached.
- [ ] Test stop, pause, resume, seek and disconnect behavior; document unsupported behavior.
- [ ] Verify supported OTA/update and recovery procedures without compromising safety.
- [ ] Record SD layout, hardware pinout, release binaries and checksums.
- [ ] Resolve release blockers and obtain explicit release approval before publishing V1.
