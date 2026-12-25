# Contributing to Domovoi

Bug reports and ideas are welcome in the issues. Write about a security problem to <hello@jourloy.com> instead, not in public.

Before a large change, open an issue first: it may not fit the plans, and your work would be lost. Any pull request may be declined.

## Rights to your changes

By opening a pull request you agree that your contribution is licensed under the [MIT License](LICENSE.md) and confirm that you
have the right to submit it. Name any code, pictures, sounds or other material by others in the pull request, with its source
and license.

## Checks

How to run each part is in [README.md](README.md#development). Run the checks of the parts you changed:

| Part | Checks |
| --- | --- |
| `backend/`, `telegram/` | `cargo fmt --check && cargo clippy --all-targets && cargo test` |
| `desktop/` | `npm test` |
| `frontend/` | `npm run lint && npm run check-types && npm test && npm run build` |

A change of the API changes [`docs/api.md`](docs/api.md) and both sides of it in the same pull request. Do not change
`frontend/packages/00`: it is a copy of a design system kept elsewhere.
