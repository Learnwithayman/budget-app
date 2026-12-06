// One change of money at a time (the app runs as one server). Two incomes saved at the same moment would otherwise
// both see the same "still missing this month" and fill an envelope twice.
let chain = Promise.resolve();

const oneAtATime = (fn) => {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
};

module.exports = { oneAtATime };
