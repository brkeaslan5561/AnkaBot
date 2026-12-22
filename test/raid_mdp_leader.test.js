const test = require('node:test');
const assert = require('node:assert/strict');
const { assignRaid } = require('../raid_assignment');

function player(id, name, role, klass, inventory) {
    return { userId: String(id), displayName: name, role, klas: klass, sira: id, inventory: {
        artifacts: inventory.artifacts || [], mounts: inventory.mounts || [],
        companions: inventory.companions || [], auras: inventory.auras || []
    } };
}

const roster = [
    player(1, 'Tank Alfa', 'tank', 'Fighter', {
        artifacts: ['Heart of the Volcano'], mounts: ['Twice-Pale', 'Snowtusk', 'Swarm', 'Red Dragon'],
        companions: ['Riotous Rothê', 'Blue Fire Eye'], auras: ['Pack Tactics', 'Mystic Aura']
    }),
    player(2, 'Tank Beta', 'tank', 'Fighter', {
        artifacts: ['Mythallar Fragment'], mounts: ['Twice-Pale', 'Snowtusk', 'Swarm', 'Red Dragon'],
        companions: ['Portobello'], auras: ['Pack Tactics']
    }),
    player(3, 'Nalk', 'heal', 'Bard', {
        artifacts: ['Dragonbone Blades'], mounts: ['Star Angler'], companions: ['Spined Devil'], auras: ['Runic Aura']
    }),
    player(4, 'Berke', 'heal', 'Paladin', {
        artifacts: ['Sigil of the Paladin'], mounts: ['Star Angler'], companions: ['Bruenor Battlehammer'], auras: ['Mystic Aura']
    }),
    player(5, 'DPS One', 'dps', 'Wizard', {
        artifacts: ['Dragonbone Blades', 'Wyvern-Venom Coated Knives', 'Marco\'s Mystic Marker'],
        mounts: ['Demonic Gravehound'], companions: ['Tutor']
    }),
    player(6, 'DPS Two', 'dps', 'Warlock', {
        artifacts: ['Nightflame Censer'], mounts: ['Demonic Gravehound'], companions: ['Flapjack']
    })
];

const raid = { zindanKodu: 'MDP', contentType: 'trial', capacity: 10 };

test('MDP allocates owned companions and tank mounts, then applies leader edits', () => {
    const initial = assignRaid(raid, roster);
    const firstTank = initial.rows.find(row => row.userId === '1');
    const secondTank = initial.rows.find(row => row.userId === '2');
    assert.equal(firstTank.mount, 'Twice-Pale');
    assert.equal(secondTank.mount, 'Snowtusk');
    assert.equal(firstTank.companion, 'Blue Fire Eye');
    assert.equal(secondTank.companion, 'Portobello');
    assert.equal(initial.rows.find(row => row.userId === '3').artifact, 'Dragonbone Blades');
    assert.notEqual(initial.rows.find(row => row.userId === '5').artifact, 'Dragonbone Blades');

    const edited = assignRaid(raid, roster, {
        '1': { mount: 'Red Dragon', companion: 'Riotous Rothê', aura: 'Mystic Aura' }
    });
    const editedTank = edited.rows.find(row => row.userId === '1');
    assert.equal(editedTank.mount, 'Red Dragon');
    assert.equal(editedTank.companion, 'Riotous Rothê');
    assert.equal(editedTank.aura, 'Mystic Aura');
});
