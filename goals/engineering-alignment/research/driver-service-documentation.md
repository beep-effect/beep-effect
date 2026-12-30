# Driver service documentation

Against `1b8fde2438`, the expanded declaration rule identified 84 placeholder
version tags and 15 tags describing parameters, results and required services.
The module headers retain all 14 version tags. No visibility marker changed.

| Driver | Placeholder tags | Other tags | Identical declaration files |
| --- | ---: | ---: | ---: |
| Anthropic | 17 | 3 | 3 |
| libpff | 32 | 8 | 6 |
| USPTO | 35 | 4 | 5 |

The live Anthropic layers describe when configuration is read. The archive
engine documents the services it captures and the digest service an export
requires. Error translation names the operation fields it preserves. The
header folding and timestamp examples cover lossless output and invalid
dates. Both number normalizers describe when they return `None`.

Run the expanded `bunx oxlint -c .oxlintrc.docs.json` on these three driver
source directories. The migrated sources produced no findings. Repeat the
[declaration comparison](ui-declaration-tags.md) for each driver against
the base. All 14 emitted declaration files matched with comments removed.
