// Creates due weekly charges for fleet riders at start-up and then every few hours.
const { generateObligations } = require('./obligations');

const INTERVAL_MIN = Number(process.env.FLEET_OBLIGATION_INTERVAL_MIN || 360);

function startFleetJobs() {
  const run = () =>
    generateObligations()
      .then((n) => {
        if (n) console.log(`[fleet] created ${n} weekly charge(s)`);
      })
      .catch((err) => console.error('[fleet] charge run failed:', err.message));
  run();
  setInterval(run, INTERVAL_MIN * 60 * 1000).unref();
}

module.exports = { startFleetJobs };
