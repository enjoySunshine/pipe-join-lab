'use strict'
// Shared timing protocol for the pipe-join lab.
//
// Protocol (fixed by the task spec):
//   * Build the two tubes ONCE, outside the timed region.
//   * Run the union twice and discard the results (warmup).
//   * Run the union five times, timing ONLY the union call.
//   * Sort the five millisecond readings ascending and take the 3rd
//     (index 2) as the median.
//
// The same protocol is used by the Node benchmark and by the browser page.

const now = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now())

const medianOfFive = (samples) => {
  const sorted = samples.slice().sort((a, b) => a - b)
  return { sorted, median: sorted[2] }
}

/**
 * Run the warmup + timed protocol.
 * @param {Function} unionOnce - performs exactly one union and returns the result
 * @param {Object} [opts]
 * @param {number} [opts.warmup=2] number of discarded warmup runs
 * @param {number} [opts.runs=5] number of timed runs
 * @returns {{samples:number[], sorted:number[], median:number, results:Array}}
 */
const runProtocol = (unionOnce, { warmup = 2, runs = 5 } = {}) => {
  // warmup runs, results discarded
  for (let w = 0; w < warmup; w++) {
    unionOnce()
  }

  const samples = new Array(runs)
  const results = new Array(runs)
  for (let r = 0; r < runs; r++) {
    const t0 = now()
    const result = unionOnce()
    const t1 = now()
    samples[r] = t1 - t0
    results[r] = result
  }

  const { sorted, median } = medianOfFive(samples)
  return { samples, sorted, median, results }
}

module.exports = { now, medianOfFive, runProtocol }
