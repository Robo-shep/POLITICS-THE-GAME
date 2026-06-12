// Playtest config: identical to balance.js except elections every 6 months,
// so the credit-spending tension is felt often enough to evaluate.
import balance from './balance.js';

export default {
  ...balance,
  monthsPerTerm: 6,
};
