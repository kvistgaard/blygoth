# blygoth-data

Private data of [blygoth](https://github.com/kvistgaard/blygoth): what is followed,
the posts fetched from there, and notifications, all in `data/`. Drafts will be
kept here too. `.github/workflows/check.yml` updates it about every 15 minutes.

Setup, once:

1. While the code repository is private, open its **Settings → Actions → General**
   and, under **Access**, allow repositories owned by the same user.
2. For phone alerts, run `node bin/blygoth.js keys` in the code repository. Here,
   under **Settings → Secrets and variables → Actions**, save `PUSH_PRIVATE_KEY` as a
   secret, and `PUSH_PUBLIC_KEY` and `PUSH_CONTACT` as variables.
