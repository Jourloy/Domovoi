# Contributing to Domovoi

Bug reports and ideas are welcome in the issues. Write about a security problem to <hello@jourloy.com> instead, not in public.

Before a large change, open an issue first: it may not fit the plans, and your work would be lost. Any pull request may be declined.

## Rights to your changes

Domovoi is distributed under the [GNU AGPL version 3](LICENSE.md). Jourloy accepts contributions under the following
separate terms.

1. You keep the copyright to your contribution.
2. You grant Jourloy a perpetual, irrevocable, worldwide, non-exclusive, royalty-free, transferable and sublicensable license to
   use, copy, change, publish, distribute and sell your contribution, as part of Domovoi or apart from it, in paid products and
   services too, and to license it to others on any terms.
3. You confirm that you wrote the contribution yourself and have the right to grant this license. If your employer has rights to
   what you write, you have its permission.
4. Code, pictures, sounds and other material by others is named in the pull request, with its source and license.
5. You are not paid for the contribution, and it comes without any warranty.

These terms take the place of the license of the repository for your contribution. To accept them, put this line into the
description of the pull request; without it the changes are not merged:

> I agree to the terms of CONTRIBUTING.md.

## Checks

How to run each part is in [README.md](README.md#development). Run the checks of the parts you changed:

| Part | Checks |
| --- | --- |
| `backend/`, `telegram/` | `cargo fmt --check && cargo clippy --all-targets && cargo test` |
| `desktop/` | `npm test` |
| `frontend/` | `npm run lint && npm run check-types && npm test && npm run build` |

A change of the API changes [`docs/api.md`](docs/api.md) and both sides of it in the same pull request. Do not change
`frontend/packages/00`: it is a copy of a design system kept elsewhere.
