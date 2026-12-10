# Contributing

EnerJee is a renewable energy planner for Indian regions: a React and TypeScript client, an Express server and a
linear-program model in `shared/model/` that the browser, the server and the tests share. `npm install && npm run dev`
runs it from a fresh checkout.

## How to engage

- **Questions and problems**: open an issue and say what you ran, your Node.js version and your OS.
- **Pull requests**: fixes and improvements to the client, the model (`shared/model/`) and the docs are welcome.
  Run `npm run check`, `npm run lint` and `npm test` before opening one, and say in the PR if any already failed
  before your change.
- **Response time**: I aim to reply to every new issue within 24 hours (India Standard Time). If I'm slower than
  that, I'll say so on the issue rather than leave it silent.

## Ground rules

1. Keep the model deterministic: the same region and settings must give the same plan.
2. A change to the model keeps every test passing; a new constraint or input comes with a test that checks it.
3. Planning assumptions live in `shared/model/regions.ts` with a note on where each number comes from.
4. Never commit secrets. Put `DATABASE_URL`, `SESSION_SECRET` and API keys in a local `.env` file, which is
   git-ignored.

## Code of conduct

Be respectful and constructive. This is a student project; good-faith questions and careful, well-documented
contributions are appreciated.
