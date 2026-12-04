# Handover intake

Status: awaiting local run against the original archive. The source archive exceeds the connector per-file download limit. No original source or firmware has been imported.

1. Download the four original handover parts into the same local directory. Retain their exact names. Keep the archive private.
2. Save `showduino_handover_intake.py` in that directory and open a terminal there. With Python 3 installed, run `python showduino_handover_intake.py` (or `py -3 showduino_handover_intake.py` on Windows).
3. The tool verifies part sizes and SHA-256 hashes, concatenates in suffix order, checks ZIP CRCs without extracting or executing archive content, and writes a local inventory and 100 MiB transport chunks. It refuses to overwrite an existing output folder. The expected format is raw byte-split ZIP; if validation fails, retain the originals and investigate the split format before proceeding.
4. Review `Showduino_intake_output/archive_inventory.json` for private paths before sharing it privately. Upload the transport chunks and manifest to a private Drive folder only if full archive transfer is needed. Do not commit raw archives, hashes of sensitive files, credentials or unreviewed content to the public repository.
5. After intake, select and audit components against the bench and GitHub baseline. Preserve original source and uncommitted work externally; do not import nested `.git` directories or run archive scripts before review.

The local script was tested with a synthetic split ZIP, including reassembly, re-chunking, checksum rejection and overwrite protection. Actual Muse archive verification is still pending.
