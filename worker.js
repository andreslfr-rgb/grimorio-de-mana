/* Runs the simulator off the page's main thread. */
importScripts("sim.js?v=17");

self.onmessage = function (e) {
  try {
    var results = e.data.jobs.map(function (job) { return CommanderSim.deckTest(job); });
    self.postMessage({ results: results });
  } catch (err) {
    self.postMessage({ error: String(err.message || err) });
  }
};
