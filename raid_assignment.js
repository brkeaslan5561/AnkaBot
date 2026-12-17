const {
    artifacts,
    mounts,
    companions,
    auras,
    findCatalogItem,
    normalizeName
} = require('./raid_catalog');
const { t } = require('./localization');

const ASSIGNMENT_BASE = 1_000_000;
const DEVOURERS_PIT_CODES = new Set(['ADP', 'MDP', 'MDPT']);
const PIT_COMPANION_IDS = ['riotous_rothe', 'portobello', 'spined_devil', 'bruenor_battlehammer', 'sartell', 'drizzt', 'black_death_scorpion', 'etrien', 'tutor', 'flapjack'];
const PIT_ONLY_COMPANION_IDS = new Set(['riotous_rothe', 'bruenor_battlehammer']);
const COMPANION_POWERS = ['Weapon Break', 'Dulled Sense', 'Armor Break', 'Slowed Reactions', 'Vulnerability', 'Personal', 'Advantage Nullfication', 'Precision Breaker'];

function isDevourersPit(raid) {
    const code = String(raid?.zindanKodu || raid?.zindan || '').toUpperCase();
    return [...DEVOURERS_PIT_CODES].some(value => code === value || code.startsWith(`${value} `) || code.startsWith(`${value} (`));
}

function roleOf(player) {
    return player.role || player.kayitRolu || player.intendedRole || 'dps';
}

function inventoryOf(player, category) {
    const inventory = player.inventory || player.envanter || {};
    return Array.isArray(inventory[category]) ? inventory[category] : [];
}

function owns(player, category, item) {
    const wanted = normalizeName(item.name);
    const aliases = new Set((item.aliases || []).map(normalizeName));
    return inventoryOf(player, category).some(value => normalizeName(value) === wanted || aliases.has(normalizeName(value)) || value === item.id);
}

function groupSlots(items) {
    const byGroup = new Map();
    for (const item of items) {
        if (!byGroup.has(item.group)) {
            byGroup.set(item.group, { id: item.group, group: item.group, items: [] });
        }
        byGroup.get(item.group).items.push(item);
    }
    return [...byGroup.values()];
}

function bestOwnedItem(player, category, slot, scoreItem) {
    let best = null;
    let bestScore = Number.NEGATIVE_INFINITY;

    for (const item of slot.items) {
        if (!owns(player, category, item)) continue;
        const score = scoreItem(item);
        if (score > bestScore) {
            best = item;
            bestScore = score;
        }
    }

    return best ? { item: best, score: bestScore } : null;
}

function assignUnique(players, slots, candidateFor) {
    const memo = new Map();
    const choices = new Map();

    function visit(playerIndex, usedMask) {
        if (playerIndex >= players.length) return 0;
        const key = `${playerIndex}:${usedMask}`;
        if (memo.has(key)) return memo.get(key);

        let bestScore = visit(playerIndex + 1, usedMask);
        let bestChoice = null;

        for (let slotIndex = 0; slotIndex < slots.length; slotIndex += 1) {
            const bit = 1 << slotIndex;
            if ((usedMask & bit) !== 0) continue;

            const candidate = candidateFor(players[playerIndex], slots[slotIndex], slotIndex, playerIndex);
            if (!candidate) continue;

            const score = candidate.score + visit(playerIndex + 1, usedMask | bit);
            if (score > bestScore) {
                bestScore = score;
                bestChoice = { slotIndex, item: candidate.item };
            }
        }

        memo.set(key, bestScore);
        choices.set(key, bestChoice);
        return bestScore;
    }

    visit(0, 0);

    const result = new Map();
    let mask = 0;
    for (let playerIndex = 0; playerIndex < players.length; playerIndex += 1) {
        const key = `${playerIndex}:${mask}`;
        const choice = choices.get(key);
        if (!choice) continue;
        result.set(players[playerIndex].userId, choice.item.name);
        mask |= 1 << choice.slotIndex;
    }

    return result;
}

function artifactScore(player, item, playerIndex) {
    const role = roleOf(player);
    let roleBonus = 0;
    if (item.priorityRoles && item.priorityRoles.includes(role)) roleBonus += 5_000;
    return ASSIGNMENT_BASE + Math.round(item.buff * 1_000) + roleBonus + (100 - item.rank) * 10 + (100 - playerIndex);
}

function availableSlots(slots, reserved = []) {
    const used = new Map();
    for (const item of reserved) used.set(item.group, (used.get(item.group) || 0) + 1);
    return slots.filter(slot => {
        const remaining = used.get(slot.group) || 0;
        if (!remaining) return true;
        used.set(slot.group, remaining - 1);
        return false;
    });
}

function assignArtifacts(players, reserved = [], devourersPit = false) {
    const eligible = artifacts.filter(item => item.id !== 'sigil_of_the_paladin' || devourersPit);
    const slots = availableSlots(groupSlots(eligible), reserved);
    return assignUnique(players, slots, (player, slot, _slotIndex, playerIndex) => {
        if (slot.items.some(item => item.id === 'sigil_of_the_paladin') && roleOf(player) !== 'heal') return null;
        const candidate = bestOwnedItem(player, 'artifacts', slot, item => artifactScore(player, item, playerIndex));
        if (!candidate) return null;
        const roleBonus = candidate.item.id === 'sigil_of_the_paladin' ? 1_000_000 : 0;
        return { item: candidate.item, score: candidate.score + roleBonus };
    });
}

function assignMounts(players, reserved = []) {
    const result = new Map();
    const dpsMounts = mounts.filter(item => item.kind === 'dps').sort((a, b) => a.rank - b.rank);
    const supportPlayers = [];

    for (const player of players) {
        if (roleOf(player) === 'dps') {
            const selected = dpsMounts.find(item => owns(player, 'mounts', item));
            if (selected) result.set(player.userId, selected.name);
        } else {
            supportPlayers.push(player);
        }
    }

    const supportSlots = availableSlots(mounts
        .filter(item => item.kind === 'debuff')
        .sort((a, b) => a.rank - b.rank)
        .map(item => ({ id: item.group, group: item.group, items: [item] })), reserved);

    const supportAssignments = assignUnique(supportPlayers, supportSlots, (player, slot, _slotIndex, playerIndex) => {
        const item = slot.items[0];
        if (!owns(player, 'mounts', item)) return null;
        return {
            item,
            score: ASSIGNMENT_BASE + (100 - item.rank) * 100 + (100 - playerIndex)
        };
    });

    for (const [userId, name] of supportAssignments.entries()) result.set(userId, name);
    return result;
}

function companionSlots(contentType, devourersPit = false) {
    const eligible = devourersPit
        ? PIT_COMPANION_IDS.map(id => companions.find(item => item.id === id)).filter(Boolean)
        : companions.filter(item => !PIT_ONLY_COMPANION_IDS.has(item.id));
    const slots = groupSlots(eligible);
    if (contentType === 'trial' && !devourersPit) {
        const blackDeath = companions.find(item => item.id === 'black_death_scorpion');
        slots.push({ id: 'black_death_scorpion_second', group: 'black_death_scorpion', items: [blackDeath], secondCopy: true });
    }
    return slots;
}

function companionScore(player, item, slot, contentType, playerIndex, devourersPit = false) {
    const role = roleOf(player);
    let score = ASSIGNMENT_BASE + (100 - item.rank) * 50 + (100 - playerIndex);

    if (role === 'dps' && item.dpsPriority) score += 5_000;
    if (role !== 'dps' && item.supportPriority) score += 5_000;
    if (devourersPit && role === 'dps' && item.id === 'drizzt') score += 20_000;

    if (contentType === 'dungeon') {
        const desired = new Set(['drizzt', 'portobello', 'black_death_scorpion', 'tutor', 'flapjack']);
        if (desired.has(item.group)) score += 10_000;
    }

    if (contentType === 'trial') {
        if (slot.secondCopy) score += 2_500;
        if (item.group === 'minsc') score -= 1_000;
    }

    return score;
}

function assignCompanions(players, contentType, reserved = [], devourersPit = false) {
    const slots = availableSlots(companionSlots(contentType, devourersPit), reserved);
    return assignUnique(players, slots, (player, slot, _slotIndex, playerIndex) => {
        const candidate = bestOwnedItem(
            player,
            'companions',
            slot,
            item => companionScore(player, item, slot, contentType, playerIndex, devourersPit)
        );
        if (!candidate) return null;
        return { item: candidate.item, score: candidate.score };
    });
}

function auraSlots(contentType) {
    const pack = auras.find(item => item.id === 'pack_tactics');
    const mystic = auras.find(item => item.id === 'mystic_aura');
    const runic = auras.find(item => item.id === 'runic_aura');
    const slots = [
        { id: 'pack_1', group: pack.group, items: [pack], kind: 'pack' },
        { id: 'mystic_1', group: mystic.group, items: [mystic], kind: 'healer' },
        { id: 'runic_1', group: runic.group, items: [runic], kind: 'healer' }
    ];
    if (contentType === 'trial') {
        slots.push({ id: 'pack_2', group: pack.group, items: [pack], kind: 'pack' });
    }
    return slots;
}

function assignAuras(players, contentType) {
    const pack = auras.find(item => item.id === 'pack_tactics');
    const tanks = players.filter(player => roleOf(player) === 'tank' && owns(player, 'auras', pack));
    const result = new Map(tanks.map(player => [player.userId, pack.name]));
    const supportPlayers = players.filter(player => roleOf(player) !== 'dps' && !result.has(player.userId));
    let reservedPacks = tanks.length;
    const slots = auraSlots(contentType).filter(slot => slot.kind !== 'pack' || reservedPacks-- <= 0);

    const remaining = assignUnique(supportPlayers, slots, (player, slot, _slotIndex, playerIndex) => {
        const role = roleOf(player);
        const item = slot.items[0];
        if (!owns(player, 'auras', item)) return null;

        if (slot.kind === 'healer' && role !== 'heal') return null;
        if (slot.kind === 'pack' && contentType === 'dungeon' && role !== 'tank') return null;

        let roleBonus = 0;
        if (slot.kind === 'pack') roleBonus = role === 'tank' ? 7_000 : 3_000;
        if (slot.kind === 'healer') roleBonus = item.id === 'mystic_aura' ? 6_000 : 4_000;

        return {
            item,
            score: ASSIGNMENT_BASE + roleBonus + (100 - item.rank) * 100 + (100 - playerIndex)
        };
    });
    for (const [userId, name] of remaining) result.set(userId, name);
    return result;
}

function applyDevourersPitTemplate(rows, players) {
    const tanks = players.filter(player => roleOf(player) === 'tank');
    const healers = players.filter(player => roleOf(player) === 'heal');
    const setOwned = (row, player, category, ids) => {
        const values = Array.isArray(ids) ? ids : [ids];
        const item = values.map(id => (category === 'artifacts' ? artifacts : category === 'mounts' ? mounts : companions).find(entry => entry.id === id))
            .find(candidate => candidate && owns(player, category, candidate));
        row[category === 'artifacts' ? 'artifact' : category === 'mounts' ? 'mount' : 'companion'] = item?.name || null;
    };
    const rowFor = player => rows.find(row => row.userId === String(player.userId));

    if (tanks[0]) {
        const row = rowFor(tanks[0]);
        setOwned(row, tanks[0], 'artifacts', 'heart_of_the_volcano');
        setOwned(row, tanks[0], 'companions', 'riotous_rothe');
        row.aura = owns(tanks[0], 'auras', auras.find(item => item.id === 'pack_tactics')) ? 'Pack Tactics' : null;
    }
    if (tanks[1]) {
        const row = rowFor(tanks[1]);
        setOwned(row, tanks[1], 'artifacts', 'mythallar_fragment');
        setOwned(row, tanks[1], 'companions', 'portobello');
        setOwned(row, tanks[1], 'mounts', 'enhanced_cauldron');
        row.aura = owns(tanks[1], 'auras', auras.find(item => item.id === 'pack_tactics')) ? 'Pack Tactics' : null;
    }

    const bard = healers.find(player => String(player.klas || player.class || '').toLowerCase().includes('bard'));
    const paladin = healers.find(player => String(player.klas || player.class || '').toLowerCase().includes('paladin'));
    if (bard) {
        const row = rowFor(bard);
        setOwned(row, bard, 'artifacts', ['dragonbone_blades', 'wyvern_knives']);
        setOwned(row, bard, 'companions', 'spined_devil');
        setOwned(row, bard, 'mounts', 'star_angler');
    }
    if (paladin) {
        const row = rowFor(paladin);
        setOwned(row, paladin, 'artifacts', 'sigil_of_the_paladin');
        setOwned(row, paladin, 'companions', 'bruenor_battlehammer');
        setOwned(row, paladin, 'mounts', 'star_angler');
    }
}

function assignCompanionPowers(players, devourersPit) {
    const byRole = role => players.filter(player => roleOf(player) === role);
    const tanks = byRole('tank');
    const healers = byRole('heal');
    const dps = byRole('dps');
    const special = { tank: ['Weapon Break', 'Vulnerability'], heal: ['Dulled Sense', 'Personal'], dps: ['Armor Break', 'Armor Break', 'Vulnerability', 'Advantage Nullfication', 'Dulled Sense', 'Slowed Reactions'] };
    const regular = { tank: ['Armor Break', 'Dulled Sense'], heal: ['Vulnerability', 'Slowed Reactions'], dps: Array(6).fill('Personal') };
    const rules = devourersPit ? special : regular;
    const result = new Map();
    if (devourersPit) {
        tanks.forEach((player, index) => result.set(String(player.userId), special.tank[index] || null));
        const paladinHealer = healers.find(player => String(player.klas || player.class || '').toLowerCase().includes('paladin'));
        const otherHealers = healers.filter(player => player !== paladinHealer);
        otherHealers.forEach((player, index) => result.set(String(player.userId), index === 0 ? 'Dulled Sense' : null));
        if (paladinHealer) result.set(String(paladinHealer.userId), 'Personal');
        dps.forEach((player, index) => result.set(String(player.userId), special.dps[index] || null));
        return result;
    }
    for (const [role, group] of [['tank', tanks], ['heal', healers], ['dps', dps]]) {
        group.forEach((player, index) => result.set(String(player.userId), rules[role][index] || null));
    }
    return result;
}

function assignmentLimit(category, item, rowRole, contentType) {
    if (!item) return 1;
    if (category === 'mount' && rowRole === 'dps' && item.kind === 'dps') return Number.POSITIVE_INFINITY;
    if (category === 'companion' && item.group === 'black_death_scorpion' && contentType === 'trial') return 2;
    if (category === 'aura' && item.group === 'pack_tactics' && contentType === 'trial') return 2;
    return 1;
}

function categoryInfo(category) {
    if (category === 'artifact') return { inventory: 'artifacts', catalog: 'artifacts' };
    if (category === 'mount') return { inventory: 'mounts', catalog: 'mounts' };
    if (category === 'companion') return { inventory: 'companions', catalog: 'companions' };
    if (category === 'aura') return { inventory: 'auras', catalog: 'auras' };
    if (category === 'companionPower') return { inventory: null, catalog: null };
    return null;
}

function applyOverrides(plan, overrides, players, contentType, language = 'tr', devourersPit = false) {
    if (!overrides || typeof overrides !== 'object') return plan;
    const playerMap = new Map(players.map(player => [String(player.userId), player]));
    const rowMap = new Map(plan.rows.map(row => [String(row.userId), row]));
    const overrideWarnings = [];
    const pinned = { artifact: new Set(), mount: new Set(), companion: new Set() };
    const displaced = new Map();
    const pack = auras.find(item => item.id === 'pack_tactics');
    const protectedTanks = new Set(players
        .filter(player => roleOf(player) === 'tank' && owns(player, 'auras', pack))
        .map(player => String(player.userId)));
    const firstTankId = players.filter(player => roleOf(player) === 'tank')[0]?.userId;

    for (const [userId, categories] of Object.entries(overrides)) {
        const row = rowMap.get(String(userId));
        const player = playerMap.get(String(userId));
        if (!row || !player || !categories) continue;

        for (const [category, requestedValue] of Object.entries(categories)) {
            const info = categoryInfo(category);
            if (!info) continue;
            if (category === 'companionPower') {
                if (requestedValue === null || requestedValue === '') row.companionPower = null;
                else if (COMPANION_POWERS.includes(requestedValue)) row.companionPower = requestedValue;
                else overrideWarnings.push(t(language, 'raid.assignment.override_missing', { player: row.displayName, category }));
                continue;
            }
            if (devourersPit) {
                const flexible = category === 'artifact' && roleOf(player) === 'dps'
                    || category === 'aura' && roleOf(player) === 'heal'
                    || category === 'mount' && roleOf(player) === 'tank' && String(userId) === String(firstTankId)
                    || category === 'companionPower';
                if (!flexible) {
                    overrideWarnings.push(t(language, 'raid.assignment.override_missing', { player: row.displayName, category }));
                    continue;
                }
            }
            // A tank who owns Pack Tactics must keep it, including after leader overrides.
            if (category === 'aura' && protectedTanks.has(String(userId))) {
                row.aura = pack.name;
                continue;
            }

            if (requestedValue === null || requestedValue === '') {
                row[category] = null;
                pinned[category]?.add(String(userId));
                continue;
            }

            const item = findCatalogItem(info.catalog, requestedValue);
            if (!item || !owns(player, info.inventory, item)) {
                overrideWarnings.push(t(language, 'raid.assignment.override_missing', { player: row.displayName, category }));
                continue;
            }
            if (category === 'companion' && devourersPit && !PIT_COMPANION_IDS.includes(item.id)) {
                overrideWarnings.push(t(language, 'raid.assignment.override_missing', { player: row.displayName, category }));
                continue;
            }
            if (category === 'companion' && !devourersPit && PIT_ONLY_COMPANION_IDS.has(item.id)) {
                overrideWarnings.push(t(language, 'raid.assignment.override_missing', { player: row.displayName, category }));
                continue;
            }
            if (category === 'artifact' && item.id === 'sigil_of_the_paladin' && (!devourersPit || roleOf(player) !== 'heal')) {
                overrideWarnings.push(t(language, 'raid.assignment.override_missing', { player: row.displayName, category }));
                continue;
            }

            const limit = category === 'companion' && devourersPit ? 1 : assignmentLimit(category, item, row.role, contentType);
            const conflicts = plan.rows.filter(otherRow => {
                if (otherRow.userId === row.userId || !otherRow[category]) return false;
                const otherItem = findCatalogItem(info.catalog, otherRow[category]);
                return otherItem && otherItem.group === item.group;
            });

            const mustClear = Math.max(0, conflicts.length - limit + 1);
            const clearable = conflicts.filter(otherRow =>
                category !== 'aura' || !protectedTanks.has(String(otherRow.userId)));
            if (clearable.length < mustClear) continue;
            for (let index = 0; index < mustClear; index += 1) {
                clearable[index][category] = null;
                pinned[category]?.delete(String(clearable[index].userId));
                displaced.set(`${clearable[index].userId}:${category}`, { row: clearable[index], category, requestedValue });
            }
            row[category] = item.name;
            pinned[category]?.add(String(userId));
        }
    }

    // Reserve the leader's explicit choices, then solve the remaining slots
    // again. This can move an automatic assignment to free an owned alternative
    // for a displaced player, without duplicates or invented inventory.
    for (const category of ['artifact', 'mount', 'companion']) {
        if (![...displaced.values()].some(entry => entry.category === category)) continue;
        const info = categoryInfo(category);
        const remaining = players.filter(player => !pinned[category].has(String(player.userId)));
        const reserved = plan.rows.filter(row => pinned[category].has(String(row.userId)) && row[category])
            .map(row => findCatalogItem(info.catalog, row[category])).filter(Boolean);
        const assignments = category === 'artifact' ? assignArtifacts(remaining, reserved, devourersPit)
            : category === 'mount' ? assignMounts(remaining, reserved) : assignCompanions(remaining, contentType, reserved, devourersPit);
        for (const row of plan.rows) if (!pinned[category].has(String(row.userId))) row[category] = assignments.get(row.userId) || null;
    }
    for (const { row, category, requestedValue } of displaced.values()) {
        if (!row[category]) overrideWarnings.push(t(language, 'raid.assignment.override_conflict', { player: row.displayName, value: requestedValue }));
    }
    plan.overrideWarnings = overrideWarnings;
    return plan;
}

function setRaidOverride(raid, players, userId, category, value) {
    const info = categoryInfo(category);
    const player = players.find(entry => String(entry.userId) === String(userId));
    if (!info || !player) throw new Error('Invalid raid plan assignment');
    if (category === 'companionPower') {
        if (value != null && !COMPANION_POWERS.includes(value)) throw new Error('Invalid companion power');
        raid.planOverrides ||= {};
        raid.planOverrides[String(userId)] ||= {};
        raid.planOverrides[String(userId)][category] = value || null;
        return;
    }
    const item = value == null ? null : findCatalogItem(info.catalog, value);
    if (value != null && (!item || !owns(player, info.inventory, item))) throw new Error('The player does not own this item');
    raid.planOverrides ||= {};
    if (item) {
        const conflicts = Object.entries(raid.planOverrides).filter(([id, choices]) => id !== String(userId) &&
            players.some(entry => String(entry.userId) === id) && findCatalogItem(info.catalog, choices[category])?.group === item.group);
        const count = Math.max(0, conflicts.length - assignmentLimit(category, item, roleOf(player), raid.contentType) + 1);
        // Removing an older explicit choice makes that player eligible for
        // automatic refill. A deliberate "empty" selection is kept elsewhere.
        for (const [id] of conflicts.slice(0, count)) delete raid.planOverrides[id][category];
    }
    raid.planOverrides[String(userId)] ||= {};
    raid.planOverrides[String(userId)][category] = item?.name || null;
}

function buildWarnings(rows, capacity, overrideWarnings = [], language = 'tr') {
    const warnings = [...overrideWarnings];
    const missingCount = Math.max(0, capacity - rows.length);
    if (missingCount > 0) warnings.push(t(language, 'raid.assignment.empty_slots', { count: missingCount }));

    for (const row of rows) {
        if (!row.artifact) warnings.push(t(language, 'raid.assignment.missing_artifact', { player: row.displayName }));
        if (!row.mount) warnings.push(t(language, 'raid.assignment.missing_mount', { player: row.displayName }));
        if (!row.companion) warnings.push(t(language, 'raid.assignment.missing_companion', { player: row.displayName }));
        if (row.role !== 'dps' && !row.aura) warnings.push(t(language, 'raid.assignment.missing_aura', { player: row.displayName }));
    }

    return [...new Set(warnings)];
}

function assignRaid(raid, players, overrides = null, language = 'tr') {
    const contentType = raid.contentType === 'dungeon' ? 'dungeon' : 'trial';
    const devourersPit = isDevourersPit(raid);
    const capacity = Number(raid.capacity) || (contentType === 'trial' ? 10 : 5);
    const orderedPlayers = [...players]
        .filter(player => player && player.userId)
        .sort((a, b) => (Number(a.sira) || 9999) - (Number(b.sira) || 9999));

    const artifactAssignments = assignArtifacts(orderedPlayers, [], devourersPit);
    const mountAssignments = assignMounts(orderedPlayers);
    const companionAssignments = assignCompanions(orderedPlayers, contentType, [], devourersPit);
    const auraAssignments = assignAuras(orderedPlayers, contentType);
    const companionPowerAssignments = assignCompanionPowers(orderedPlayers, devourersPit);

    const rows = orderedPlayers.map(player => ({
        userId: String(player.userId),
        displayName: player.displayName || player.mention || `Oyuncu ${player.sira || ''}`.trim(),
        mention: player.mention || `<@${player.userId}>`,
        role: roleOf(player),
        klass: player.klas || player.class || '',
        artifact: artifactAssignments.get(player.userId) || null,
        mount: mountAssignments.get(player.userId) || null,
        companion: companionAssignments.get(player.userId) || null,
        companionPower: companionPowerAssignments.get(String(player.userId)) || null,
        aura: auraAssignments.get(player.userId) || null
    }));

    if (devourersPit) applyDevourersPitTemplate(rows, orderedPlayers);

    const plan = {
        contentType,
        capacity,
        rows,
        warnings: [],
        createdAt: Date.now()
    };

    applyOverrides(plan, overrides, orderedPlayers, contentType, language, devourersPit);
    plan.warnings = buildWarnings(plan.rows, capacity, plan.overrideWarnings || [], language);
    delete plan.overrideWarnings;
    return plan;
}

module.exports = {
    assignRaid,
    applyOverrides,
    setRaidOverride,
    assignmentLimit,
    buildWarnings,
    COMPANION_POWERS,
    roleOf,
    inventoryOf
};
