'use strict'
const { analyze } = require('./analysis.cjs')
const { recommend } = require('./ranking.cjs')

function simulate(snapshot, selection) {
  const { candidates, blocked, message, ...meta } = recommend(snapshot)
  const match = row => row.slotId === selection.slotId && row.toId === selection.toId
  const move = candidates.find(match)
  if (move) return { ...meta, ...move }
  const issue = blocked.find(match) ?? blocked.find(b => b.slotId === selection.slotId && b.toId === null)
  return { ...meta, canApply:false, code:issue?.code ?? 'NO_ELIGIBLE_MOVE',
    reason:issue?.reason ?? (candidates.length ? 'Select an eligible booking and instructor.' : message),
    review:issue?.review ?? false }
}

module.exports = { analyze, recommend, simulate }
