const { assertPortFree, compose, waitUntilHealthy } = require("./compose");

module.exports = async function globalSetup() {
  await assertPortFree();
  compose("up", "-d", "--build");
  await waitUntilHealthy();
};
