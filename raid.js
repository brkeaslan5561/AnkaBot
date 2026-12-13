const {
    SlashCommandBuilder,
    EmbedBuilder,
    ActionRowBuilder,
    StringSelectMenuBuilder,
    ButtonBuilder,
    ButtonStyle,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    AttachmentBuilder,
    PermissionFlagsBits
} = require('discord.js');
const fs = require('fs');
const path = require('path');
const { createHash } = require('node:crypto');
const { selectOptions, findCatalogItem } = require('./raid_catalog');
const { assignRaid, inventoryOf, setRaidOverride, COMPANION_POWERS } = require('./raid_assignment');
const { renderRaidTable } = require('./raid_table');
const { createLeaderReview } = require('./raid_leader');
const { createRaidCreation } = require('./raid_creation');
const { scheduleCommand, shareScheduleCommand, canManage, publicationTime, scheduledConfirmation, publicationMarker, createPublicationWorker } = require('./raid_schedule');
const { createShareSchedule } = require('./share_schedule');
const { createTimePreferences, resolveRaidTimeEdit } = require('./raid_time');
const { sendEmojiSafe, emojiSafeInteraction } = require('./raid_emojis');
const {
    t,
    getGuildLanguage,
    languageForInteraction,
    languageForUser,
    formatDiscordTimestamp
} = require('./localization');

const RAID_DATA_DOSYASI = path.join(__dirname, 'raid_data.json');
const PROFIL_DATA_DOSYASI = path.join(__dirname, 'raid_profiles.json');
const KATILIM_DATA_DOSYASI = path.join(__dirname, 'raid_attendance.json');
const NONE_VALUE = '__none__';
const DRAFT_BEFORE_SECONDS = 30 * 60;
const FINAL_BEFORE_SECONDS = 15 * 60;
const CHECKPOINT_BEFORE_SECONDS = 5 * 60;
const ATTENDANCE_GRACE_SECONDS = 15 * 60;
const PROFILE_REFRESH_VERSION = 1;

const raidHafizasi = new Map();
const profilSecimHafizasi = new Map();
const dogrulanmisRaidMesajlari = new Map();
let profilVerisi = { profiles: {} };
let katilimVerisi = { players: {} };
let schedulerTimer = null;
let schedulerRunning = false;

const DUNGEON_CODES = new Set(['MJS', 'MTIC', 'MLOMD', 'AJS']);
const TRIAL_CODES = new Set(['MSH', 'MSOD', 'MGZM', 'MZC', 'TOMM', 'ASH', 'ADP', 'MDP', 'MDPT']);

const zindanListesi = [
    { label: 'MJS (Master Jotunskar)', value: 'MJS', description: '5 kişilik zindan', contentType: 'dungeon' },
    { label: 'MTIC (Master Imperial Citadel)', value: 'MTIC', description: '5 kişilik zindan', contentType: 'dungeon' },
    { label: 'MLOMD (Master Lair of the Mad Mage)', value: 'MLOMD', description: '5 kişilik zindan', contentType: 'dungeon' },
    { label: 'AJS (Advanced Jotunskar)', value: 'AJS', description: '5 kişilik zindan', contentType: 'dungeon' },
    { label: 'MSH (Master Soul Harvester)', value: 'MSH', description: '10 kişilik trial', contentType: 'trial' },
    { label: 'MSOD (Master Shackles of Divinity)', value: 'MSOD', description: '10 kişilik trial', contentType: 'trial' },
    { label: 'MGZM (Master Gzemnid)', value: 'MGZM', description: '10 kişilik trial', contentType: 'trial' },
    { label: 'MZC (Master Zariel)', value: 'MZC', description: '10 kişilik trial', contentType: 'trial' },
    { label: 'TOMM (Tower of The Mad Mage)', value: 'TOMM', description: '10 kişilik trial', contentType: 'trial' },
    { label: 'ASH (Advanced Soul Harvester)', value: 'ASH', description: '10 kişilik trial', contentType: 'trial' },
    { label: "ADP (Advanced Devourer's Pit)", value: 'ADP', description: '10 kişilik trial', contentType: 'trial' },
    { label: "MDP (Master Devourer's Pit)", value: 'MDP', description: '10 kişilik trial', contentType: 'trial' },
    { label: "MDPT (Master Devourer's Pit Training)", value: 'MDPT', description: '10 kişilik trial', contentType: 'trial' },
    { label: 'Diğer (Kendin Yaz)', value: 'custom', description: 'Özel zindan veya trial adı' }
];

const klasSecenekleri = {
    tank: [
        { label: 'Paladin (Tank)', value: 'Paladin', emoji: '<:klaspaladin:1506316091322929163>' },
        { label: 'Fighter (Tank)', value: 'Fighter', emoji: '<:klasfighter:1506316057407655956>' },
        { label: 'Barbarian (Tank)', value: 'Barbarian', emoji: '<:klasbarbar:1506315488073093142>' }
    ],
    heal: [
        { label: 'Paladin (Heal)', value: 'Paladin', emoji: '<:klaspaladin:1506316091322929163>' },
        { label: 'Cleric (Heal)', value: 'Cleric', emoji: '<:klascleric:1506315663860568164>' },
        { label: 'Bard (Heal)', value: 'Bard', emoji: '<:klasbard:1506315579521372210>' },
        { label: 'Warlock (Heal)', value: 'Warlock', emoji: '<:klaswarlock:1511349605466378240>' }
    ],
    dps: [
        { label: 'Barbarian', value: 'Barbarian', emoji: '<:klasbarbar:1506315488073093142>' },
        { label: 'Cleric', value: 'Cleric', emoji: '<:klascleric:1506315663860568164>' },
        { label: 'Fighter', value: 'Fighter', emoji: '<:klasfighter:1506316057407655956>' },
        { label: 'Warlock', value: 'Warlock', emoji: '<:klaswarlock:1511349605466378240>' },
        { label: 'Rogue', value: 'Rogue', emoji: '<:klasrogue:1506316128090329099>' },
        { label: 'Wizard', value: 'Wizard', emoji: '<:klaswizard:1506316021664055408>' },
        { label: 'Ranger', value: 'Ranger', emoji: '<:klasranger:1506315982912753694>' },
        { label: 'Bard', value: 'Bard', emoji: '<:klasbard:1506315579521372210>' }
    ]
};
klasSecenekleri.yedek = [...new Map(
    Object.values(klasSecenekleri).flat().map(item => [item.value, {
        label: item.value,
        value: item.value,
        emoji: item.emoji
    }])
).values()];

const gunListesi = Array.from({ length: 31 }, (_, index) => ({ label: `${index + 1}`, value: `${index + 1}` }));
const ayListesi = [
    { label: 'Ocak', value: '0' }, { label: 'Şubat', value: '1' }, { label: 'Mart', value: '2' },
    { label: 'Nisan', value: '3' }, { label: 'Mayıs', value: '4' }, { label: 'Haziran', value: '5' },
    { label: 'Temmuz', value: '6' }, { label: 'Ağustos', value: '7' }, { label: 'Eylül', value: '8' },
    { label: 'Ekim', value: '9' }, { label: 'Kasım', value: '10' }, { label: 'Aralık', value: '11' }
];
const raidKomutu = new SlashCommandBuilder()
    .setName('raid-oluştur')
    .setNameLocalizations({ 'en-US': 'create-raid', 'en-GB': 'create-raid' })
    .setDescription('Yeni bir trial veya zindan etkinlik kartı hazırlar.')
    .setDescriptionLocalizations({ 'en-US': 'Create a new trial or dungeon event card.', 'en-GB': 'Create a new trial or dungeon event card.' });

const raidOyuncuEkleKomutu = new SlashCommandBuilder()
    .setName('raid-oyuncu-ekle')
    .setNameLocalizations({ 'en-US': 'raid-add-player', 'en-GB': 'raid-add-player' })
    .setDescription('Oluşturulan bir raide yönetici tarafından manuel olarak oyuncu ekler.')
    .setDescriptionLocalizations({ 'en-US': 'Add a player to an existing raid as an officer.', 'en-GB': 'Add a player to an existing raid as an officer.' })
    .addStringOption(option => option.setName('id').setDescription('Raid ID bilgisini seçin.').setDescriptionLocalizations({ 'en-US': 'Select the raid ID.', 'en-GB': 'Select the raid ID.' }).setRequired(true).setAutocomplete(true))
    .addStringOption(option => option.setName('role').setDescription('Oyuncunun rolü').setDescriptionLocalizations({ 'en-US': 'Player role', 'en-GB': 'Player role' }).setRequired(true).addChoices(
        { name: 'TANK', value: 'tank' },
        { name: 'HEALER', value: 'heal' },
        { name: 'DPS', value: 'dps' },
        { name: 'YEDEK', value: 'yedek' }
    ))
    .addUserOption(option => option.setName('member').setDescription('Eklenecek oyuncuyu seçin.').setDescriptionLocalizations({ 'en-US': 'Choose the player to add.', 'en-GB': 'Choose the player to add.' }).setRequired(true))
    .addStringOption(option => option.setName('klas').setDescription('Oyuncunun klasını yazın.').setDescriptionLocalizations({ 'en-US': "Enter the player's class.", 'en-GB': "Enter the player's class." }).setRequired(true));

const raidDuzenleKomutu = new SlashCommandBuilder()
    .setName('düzenle')
    .setNameLocalizations({ 'en-US': 'edit-raid', 'en-GB': 'edit-raid' })
    .setDescription('Raid kartının gün, ay, saat veya açıklamasını düzenler.')
    .setDescriptionLocalizations({ 'en-US': 'Edit the date, time, or description of a raid.', 'en-GB': 'Edit the date, time, or description of a raid.' })
    .addStringOption(option => option.setName('id').setDescription('Düzenlenecek Raid ID bilgisini seçin.').setDescriptionLocalizations({ 'en-US': 'Select the raid ID to edit.', 'en-GB': 'Select the raid ID to edit.' }).setRequired(true).setAutocomplete(true))
    .addIntegerOption(option => option.setName('gun').setNameLocalizations({ 'en-US': 'day', 'en-GB': 'day' }).setDescription('Yeni gün').setDescriptionLocalizations({ 'en-US': 'New day', 'en-GB': 'New day' }).setMinValue(1).setMaxValue(31).setRequired(false))
    .addIntegerOption(option => option.setName('ay').setNameLocalizations({ 'en-US': 'month', 'en-GB': 'month' }).setDescription('Yeni ay').setDescriptionLocalizations({ 'en-US': 'New month', 'en-GB': 'New month' }).setMinValue(1).setMaxValue(12).setRequired(false))
    .addStringOption(option => option.setName('saat').setNameLocalizations({ 'en-US': 'time', 'en-GB': 'time' }).setDescription('Yeni saat, örn. 21:30').setDescriptionLocalizations({ 'en-US': 'New time, e.g. 21:30', 'en-GB': 'New time, e.g. 21:30' }).setRequired(false))
    .addStringOption(option => option.setName('aciklama').setNameLocalizations({ 'en-US': 'description', 'en-GB': 'description' }).setDescription('Yeni açıklama').setDescriptionLocalizations({ 'en-US': 'New description', 'en-GB': 'New description' }).setRequired(false))
    .addIntegerOption(option => option.setName('yil').setNameLocalizations({ 'en-US': 'year', 'en-GB': 'year' }).setDescription('Yeni yıl / New year').setMinValue(2000).setMaxValue(2100))
    .addStringOption(option => option.setName('saat-dilimi').setNameLocalizations({ 'en-US': 'time-zone', 'en-GB': 'time-zone' }).setDescription('IANA saat dilimi / IANA time zone (Europe/Istanbul)'))
    .addStringOption(option => option.setName('tekrar-saati').setNameLocalizations({ 'en-US': 'repeated-time', 'en-GB': 'repeated-time' }).setDescription('Tekrarlanan yerel saat / Repeated local time').addChoices(
        { name: 'İlk / Earlier', value: 'earlier' }, { name: 'İkinci / Later', value: 'later' }
    ))
    .addBooleanOption(option => option.setName('cancel-scheduled').setDescription('Cancel an unpublished scheduled raid.'));

function interactionLanguage(interaction) {
    return languageForInteraction(interaction);
}

function raidLanguage(raid) {
    return ['tr', 'en'].includes(raid?.displayLanguage)
        ? raid.displayLanguage
        : getGuildLanguage(raid?.guildId);
}

function roleLabel(language, role) {
    return t(language, `raid.role.${role === 'heal' ? 'heal' : role || 'dps'}`);
}

function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
}

function atomicJsonWrite(filePath, value) {
    const tempPath = `${filePath}.tmp`;
    const fd = fs.openSync(tempPath, 'w');
    try {
        fs.writeFileSync(fd, JSON.stringify(value, null, 2), 'utf8');
        fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(tempPath, filePath);
}

function safeJsonRead(filePath, fallback) {
    try {
        if (!fs.existsSync(filePath)) return deepClone(fallback);
        const text = fs.readFileSync(filePath, 'utf8').trim();
        return text ? JSON.parse(text) : deepClone(fallback);
    } catch (error) {
        console.error(`${path.basename(filePath)} okunamadı:`, error);
        return deepClone(fallback);
    }
}

function discordTarihMetniOlustur(unixZamani) {
    return `${formatDiscordTimestamp(unixZamani, 'F')} (${formatDiscordTimestamp(unixZamani, 'R')})`;
}

function contentTypeFromValue(value) {
    const upper = String(value || '').toUpperCase();
    const dungeon = [...DUNGEON_CODES].find(code => upper.includes(code));
    if (dungeon) return 'dungeon';
    const trial = [...TRIAL_CODES].find(code => upper.includes(code));
    if (trial) return 'trial';
    return 'trial';
}

function capacityForType(contentType) {
    return contentType === 'dungeon' ? 5 : 10;
}

function dpsLimitForRaid(raid) {
    const name = String(raid.zindanKodu || raid.zindan || '').trim().toUpperCase();
    if (/^MSOD(?:\s|\(|$)/.test(name) || name === 'MASTER SHACKLES OF DIVINITY') return 7;
    if (/^MSH(?:\s|\(|$)/.test(name) || name === 'MASTER SOUL HARVESTER') return 6;
    return Infinity;
}

function hasRaidRoleSpace(raid, role) {
    return mainCount(raid) < raid.capacity && (role !== 'dps' || raid.dpsler.length < dpsLimitForRaid(raid));
}

function allClassOptions() {
    return Object.values(klasSecenekleri).flat();
}

function classEmoji(className) {
    const lower = String(className || '').toLowerCase();
    const match = allClassOptions().find(item => item.value.toLowerCase() === lower || item.label.toLowerCase().includes(lower));
    return match ? match.emoji : '🔹';
}

function normalizeInventory(inventory) {
    const source = inventory || {};
    const values = category => Array.isArray(source[category])
        ? source[category].map(value => findCatalogItem(category, value)?.name || value)
        : [];
    return {
        artifacts: values('artifacts'),
        mounts: values('mounts'),
        companions: values('companions'),
        auras: values('auras')
    };
}

function participantFromLegacy(record, order, role) {
    if (record && typeof record === 'object' && !Array.isArray(record)) {
        const userId = record.userId ? String(record.userId) : null;
        return {
            userId,
            mention: record.mention || (userId ? `<@${userId}>` : 'Bilinmeyen oyuncu'),
            displayName: record.displayName || record.name || record.mention || 'Bilinmeyen oyuncu',
            klas: record.klas || record.class || null,
            klasEmoji: record.klasEmoji || record.emoji || classEmoji(record.klas || record.class),
            role: role === 'yedek' ? 'yedek' : (record.role || role),
            intendedRole: record.intendedRole || record.hedefRol || (role === 'yedek' ? 'yedek' : role),
            inventory: normalizeInventory(record.inventory || record.envanter),
            sira: Number(record.sira || record.kayitSirasi || record.order || order)
        };
    }

    const text = String(record || '').trim();
    const id = text.match(/<@!?(\d+)>/)?.[1] || null;
    const mention = text.match(/<@!?\d+>/)?.[0] || text.replace(/\s*\([^)]*\)/g, '');
    const inside = text.match(/\((.*?)\)/)?.[1] || '';
    const emoji = inside.match(/<a?:[^>]+>/)?.[0] || '🔹';
    const className = inside.replace(/<a?:[^>]+>/g, '').trim() || null;
    return {
        userId: id,
        mention,
        displayName: mention,
        klas: className,
        klasEmoji: emoji,
        role: role === 'yedek' ? 'yedek' : role,
        intendedRole: role === 'yedek' ? 'yedek' : role,
        inventory: normalizeInventory(),
        sira: order
    };
}

function normalizeRaid(raid) {
    const lists = [
        ['tanklar', 'tank'],
        ['healerlar', 'heal'],
        ['dpsler', 'dps'],
        ['yedekler', 'yedek']
    ];
    let nextOrder = 1;
    let maxOrder = 0;

    for (const [listName, role] of lists) {
        const list = Array.isArray(raid[listName]) ? raid[listName] : [];
        raid[listName] = list.map(record => {
            const normalized = participantFromLegacy(record, nextOrder, role);
            normalized.sira = Number(normalized.sira) || nextOrder;
            maxOrder = Math.max(maxOrder, normalized.sira);
            nextOrder = Math.max(nextOrder + 1, maxOrder + 1);
            return normalized;
        });
    }

    raid.contentType = raid.contentType || contentTypeFromValue(raid.zindanKodu || raid.zindan);
    raid.capacity = Number(raid.capacity) || capacityForType(raid.contentType);
    raid.siradakiSira = Math.max(Number(raid.siradakiSira) || 1, maxOrder + 1);
    raid.planOverrides = raid.planOverrides && typeof raid.planOverrides === 'object' ? raid.planOverrides : {};
    raid.planNeedsRefresh = Boolean(raid.planNeedsRefresh);
    raid.draftSent = Boolean(raid.draftSent);
    raid.finalSent = Boolean(raid.finalSent);
    raid.fiveMinuteCheckpointSent = Boolean(raid.fiveMinuteCheckpointSent);
    raid.kickoffFinalSent = Boolean(raid.kickoffFinalSent);
    raid.planApproved = Boolean(raid.planApproved);
    raid.kapandi = Boolean(raid.kapandi);
    raid.attendancePromptSent = Boolean(raid.attendancePromptSent);
    raid.attendanceCompleted = Boolean(raid.attendanceCompleted);
    raid.attendanceRoster = Array.isArray(raid.attendanceRoster) ? raid.attendanceRoster : [];
    raid.attendanceDraftAbsentIds = Array.isArray(raid.attendanceDraftAbsentIds) ? raid.attendanceDraftAbsentIds.map(String) : [];
    raid.attendanceResult = raid.attendanceResult && typeof raid.attendanceResult === 'object' ? raid.attendanceResult : null;
    raid.registrationReminderSentUsers = Array.isArray(raid.registrationReminderSentUsers) ? raid.registrationReminderSentUsers.map(String) : [];
    return raid;
}

function loadRaids() {
    // Fail closed on corrupt/unreadable raid data instead of overwriting it
    // with an empty store and losing pending publication claims.
    const data = fs.existsSync(RAID_DATA_DOSYASI) ? JSON.parse(fs.readFileSync(RAID_DATA_DOSYASI, 'utf8')) : { raids: {} };
    const raids = Array.isArray(data) ? Object.fromEntries(data) : (data.raids || data);
    for (const [messageId, raid] of Object.entries(raids || {})) {
        if (messageId && raid && typeof raid === 'object') raidHafizasi.set(messageId, normalizeRaid(raid));
    }
    console.log(`✅ ${raidHafizasi.size} raid kaydı diskten yüklendi.`);
}

function saveAllRaids() {
    atomicJsonWrite(RAID_DATA_DOSYASI, { raids: Object.fromEntries(raidHafizasi.entries()) });
}

function saveRaid(messageId, raid) {
    const key = String(messageId);
    const previous = raidHafizasi.get(key);
    raidHafizasi.set(key, normalizeRaid(raid));
    try { saveAllRaids(); }
    catch (error) {
        if (previous) raidHafizasi.set(key, previous); else raidHafizasi.delete(key);
        throw error;
    }
}

function raidMesajKayitlariniSil(messageIds) {
    const previous = new Map(raidHafizasi);
    let silinenKayitSayisi = 0;
    for (const messageId of messageIds) {
        const normalizedId = String(messageId || '');
        if (!normalizedId) continue;
        dogrulanmisRaidMesajlari.delete(normalizedId);
        if (raidHafizasi.delete(normalizedId)) silinenKayitSayisi += 1;
    }
    if (silinenKayitSayisi > 0) {
        try { saveAllRaids(); }
        catch (error) { for (const [key, raid] of previous) raidHafizasi.set(key, raid); throw error; }
    }
    return silinenKayitSayisi;
}

function raidMesajiSilindi(messageId) {
    return raidMesajKayitlariniSil([messageId]) > 0;
}

function loadProfiles() {
    profilVerisi = safeJsonRead(PROFIL_DATA_DOSYASI, { profiles: {} });
    if (!profilVerisi.profiles || typeof profilVerisi.profiles !== 'object') profilVerisi.profiles = {};
}

function normalizeAttendanceRecord(record = {}) {
    return {
        totalAbsences: Math.max(0, Number(record.totalAbsences) || 0),
        strikeCount: Math.max(0, Math.min(2, Number(record.strikeCount) || 0)),
        pendingPenalties: Math.max(0, Number(record.pendingPenalties) || 0),
        blockedRaidIds: Array.isArray(record.blockedRaidIds) ? record.blockedRaidIds.map(String).slice(-50) : [],
        history: Array.isArray(record.history) ? record.history.slice(-100) : []
    };
}

function loadAttendance() {
    katilimVerisi = safeJsonRead(KATILIM_DATA_DOSYASI, { players: {} });
    if (!katilimVerisi.players || typeof katilimVerisi.players !== 'object') katilimVerisi.players = {};
    for (const [userId, record] of Object.entries(katilimVerisi.players)) {
        katilimVerisi.players[userId] = normalizeAttendanceRecord(record);
    }
}

function saveAttendance() {
    atomicJsonWrite(KATILIM_DATA_DOSYASI, katilimVerisi);
}

function attendanceRecord(userId) {
    const id = String(userId);
    if (!katilimVerisi.players[id]) katilimVerisi.players[id] = normalizeAttendanceRecord();
    else katilimVerisi.players[id] = normalizeAttendanceRecord(katilimVerisi.players[id]);
    return katilimVerisi.players[id];
}

function raidPenaltyStatus(userId, messageId, consume = true) {
    const record = attendanceRecord(userId);
    const raidId = String(messageId);
    if (record.blockedRaidIds.includes(raidId)) {
        return { blocked: true, consumed: false, pendingPenalties: record.pendingPenalties, record };
    }
    if (record.pendingPenalties <= 0) {
        return { blocked: false, consumed: false, pendingPenalties: 0, record };
    }
    if (!consume) {
        return { blocked: true, consumed: false, pendingPenalties: record.pendingPenalties, record };
    }
    record.pendingPenalties -= 1;
    record.blockedRaidIds = [...record.blockedRaidIds.filter(id => id !== raidId), raidId].slice(-50);
    saveAttendance();
    return { blocked: true, consumed: true, pendingPenalties: record.pendingPenalties, record };
}

function absenceApplied(userId, raid, messageId) {
    const record = attendanceRecord(userId);
    record.totalAbsences += 1;
    record.strikeCount += 1;
    let penaltyTriggered = false;
    if (record.strikeCount >= 3) {
        record.strikeCount = 0;
        record.pendingPenalties += 1;
        penaltyTriggered = true;
    }
    record.history.push({
        raidId: String(messageId),
        raidName: raid.zindan || raid.zindanKodu || 'Raid',
        unixZamani: Number(raid.unixZamani) || null,
        markedAt: Date.now()
    });
    record.history = record.history.slice(-100);
    saveAttendance();
    return { ...record, penaltyTriggered };
}

function penaltyMessage(status, language = 'tr') {
    const remaining = Number(status.pendingPenalties) || 0;
    if (status.consumed) {
        return t(language, 'raid.penalty.consumed', {
            remaining: remaining > 0 ? `\n${language === 'tr' ? 'Bekleyen ek raid cezanız' : 'Additional pending raid penalties'}: **${remaining}**` : ''
        });
    }
    return t(language, 'raid.penalty.blocked', {
        remaining: remaining > 0 ? `\n${language === 'tr' ? 'Bekleyen ek raid cezanız' : 'Additional pending raid penalties'}: **${remaining}**` : ''
    });
}

function profileClassKey(className) {
    return String(className || '').trim().replace(/[Iİı]/g, 'i').toLowerCase()
        .replace(/\s*\((?:tank|heal|healer|dps|damage|support)\)\s*$/, '').trim();
}

function findSavedProfile(profiles, className) {
    const key = profileClassKey(className);
    return Object.entries(profiles || {})
        .filter(([storedKey, profile]) => profile && profileClassKey(profile.className || storedKey) === key)
        .sort((a, b) => (Number(b[1].updatedAt) || 0) - (Number(a[1].updatedAt) || 0))[0]?.[1] || null;
}

function getProfile(userId, className) {
    const profile = findSavedProfile(profilVerisi.profiles?.[String(userId)], className);
    return profile ? deepClone(profile) : null;
}

function profileRefreshRequested(userId) {
    return Number(profilVerisi.profiles?.[String(userId)]?._profileRefreshVersion) >= PROFILE_REFRESH_VERSION;
}

function manualPlayerInventory(raid, userId, className, profile) {
    if (profile) return normalizeInventory(profile.inventory);
    // A repeated manual add must not erase equipment already saved on this
    // player's raid entry. Never borrow inventory from another class or user.
    const existing = ['tanklar', 'healerlar', 'dpsler', 'yedekler'].flatMap(key => raid[key] || [])
        .find(player => String(player.userId) === String(userId) && profileClassKey(player.klas || player.class) === profileClassKey(className));
    return normalizeInventory(existing?.inventory || existing?.envanter);
}

function saveProfile(userId, className, inventory) {
    const id = String(userId);
    if (!profilVerisi.profiles[id]) profilVerisi.profiles[id] = {};
    profilVerisi.profiles[id]._profileRefreshVersion = PROFILE_REFRESH_VERSION;
    profilVerisi.profiles[id][profileClassKey(className)] = {
        className,
        inventory: normalizeInventory(inventory),
        updatedAt: Date.now()
    };
    atomicJsonWrite(PROFIL_DATA_DOSYASI, profilVerisi);
}

function mainParticipants(raid) {
    return [...raid.tanklar, ...raid.healerlar, ...raid.dpsler]
        .sort((a, b) => (Number(a.sira) || 9999) - (Number(b.sira) || 9999));
}

function mainCount(raid) {
    return raid.tanklar.length + raid.healerlar.length + raid.dpsler.length;
}

function rosterFingerprint(raid) {
    return mainParticipants(raid).map(player => {
        const inventory = normalizeInventory(player.inventory);
        return [
            player.userId,
            player.role,
            player.klas,
            ...inventory.artifacts,
            ...inventory.mounts,
            ...inventory.companions,
            ...inventory.auras
        ].join('|');
    }).join('::');
}

function planInputFingerprint(raid) {
    return JSON.stringify({
        roster: rosterFingerprint(raid),
        overrides: raid.planOverrides || {},
        approved: Boolean(raid.planApproved)
    });
}

function markPlanDirty(raid) {
    raid.planNeedsRefresh = true;
    raid.planApproved = false;
}

function isRaidClosed(raid) {
    return Number(raid.unixZamani || 0) > 0 && Number(raid.unixZamani) <= Math.floor(Date.now() / 1000);
}

function listText(list, isReserve = false, language = 'tr') {
    if (!Array.isArray(list) || list.length === 0) return '\u200b';
    return [...list]
        .sort((a, b) => (Number(a.sira) || 9999) - (Number(b.sira) || 9999))
        .map(player => {
            const targetRole = isReserve && player.intendedRole && player.intendedRole !== 'yedek'
                ? ` • ${roleLabel(language, player.intendedRole)}`
                : '';
            return `${player.klasEmoji || classEmoji(player.klas)} **${player.sira || '?'}** ${player.mention}${targetRole}`;
        })
        .join('\n');
}

function raidEmbedOlustur(raid, language = raidLanguage(raid)) {
    normalizeRaid(raid);
    const closed = isRaidClosed(raid);
    const color = closed ? '#E53935' : '#1D8BD1';
    const englishOnly = raid.englishOnly === true;
    if (englishOnly) language = 'en';
    const title = englishOnly ? (closed ? 'ASHES OF ANKA RAID · CLOSED' : 'ASHES OF ANKA RAID · REGISTRATION') : closed ? '🔴 ASHES OF ANKA RAID · KAPANDI / CLOSED' : 'ASHES OF ANKA RAID · KAYIT / REGISTRATION';
    const typeLabel = raid.contentType === 'dungeon' ? (englishOnly ? 'DUNGEON' : 'ZİNDAN') : 'TRIAL';
    const joined = mainCount(raid);
    const linkedTitle = `[${String(raid.zindan || raid.zindanKodu || 'RAID').toUpperCase()}](https://discord.com)`;
    const statusLine = englishOnly ? (closed ? '\n\n**THIS EVENT HAS ENDED; REGISTRATION IS CLOSED.**' : '') : closed ? '\n\n**ETKİNLİK SONA ERDİ, KAYIT KAPALI. / THIS EVENT HAS ENDED; REGISTRATION IS CLOSED.**' : '';
    // Preserve descriptions saved by the previous bilingual-description version.
    const emptyDescriptions = new Set(['AÇIKLAMA YOK / NO DESCRIPTION', 'Açıklama yok / No description', t('tr', 'raid.creation.no_description'), t('en', 'raid.creation.no_description')]);
    const description = String(raid.aciklama ?? [raid.descriptions?.tr, raid.descriptions?.en].filter(Boolean).join('\n'))
        .split('\n').filter(line => !emptyDescriptions.has(line.trim())).join('\n').trim();
    const descriptionLine = description ? `\n\n<:zaciklama:1527641028171923537> **${englishOnly ? 'DESCRIPTION' : 'AÇIKLAMA / DESCRIPTION'}:**\n ${description}` : '';
    const timestamp = Number(raid.unixZamani);
    const timeLine = timestamp > 0 && Number.isFinite(new Date(timestamp * 1000).getTime())
        ? discordTarihMetniOlustur(timestamp) : raid.tarih || '—';

    return new EmbedBuilder()
        .setColor(color)
        .setTitle(title)
        .setDescription(`## ${linkedTitle}\n\n**${typeLabel}**\n**PLAYERS:** ${joined}/${raid.capacity} • **RESERVE:** ${raid.yedekler.length}\n\n<:ztarih:1527640859380813945> **${englishOnly ? 'DATE' : 'TARİH / DATE'}:**\n ${timeLine}${descriptionLine}${statusLine}`)
        .addFields(
            { name: `<:ztank:1527640905073295440> ${roleLabel(language, 'tank')} (${raid.tanklar.length})`, value: listText(raid.tanklar, false, language), inline: true },
            { name: `<:zhealer:1527640985520312440> ${roleLabel(language, 'heal')} (${raid.healerlar.length})`, value: listText(raid.healerlar, false, language), inline: true },
            { name: `<:zdps:1527640943191265310> ${roleLabel(language, 'dps')} (${raid.dpsler.length}${Number.isFinite(dpsLimitForRaid(raid)) ? `/${dpsLimitForRaid(raid)}` : ''})`, value: listText(raid.dpsler, false, language), inline: true },
            { name: `<:zyedek:1527640786185879573> RESERVE (${raid.yedekler.length})`, value: listText(raid.yedekler, true, language), inline: true }
        )
        .setTimestamp()
        .setFooter({ text: `ASHES OF ANKA • ${joined}/${raid.capacity}${raid.raidId ? ` • ${publicationMarker(raid)}` : ''}` });
}

function raidButtonRow(disabled = false, language = 'tr') {
    const tank = new ButtonBuilder().setCustomId('raid_join_tank').setLabel('TANK').setEmoji('<:ztank:1527640905073295440>').setStyle(ButtonStyle.Primary).setDisabled(disabled);
    const healer = new ButtonBuilder().setCustomId('raid_join_heal').setLabel('HEALER').setEmoji('<:zhealer:1527640985520312440>').setStyle(ButtonStyle.Success).setDisabled(disabled);
    const dps = new ButtonBuilder().setCustomId('raid_join_dps').setLabel('DPS').setEmoji('<:zdps:1527640943191265310>').setStyle(ButtonStyle.Danger).setDisabled(disabled);
    const reserve = new ButtonBuilder().setCustomId('raid_join_yedek').setLabel('RESERVE').setEmoji('<:zyedek:1527640786185879573>').setStyle(ButtonStyle.Secondary).setDisabled(disabled);
    const leave = new ButtonBuilder().setCustomId('raid_leave').setLabel('EXIT').setEmoji('<:zcikis:1527641065614741684>').setStyle(ButtonStyle.Secondary).setDisabled(disabled);
    return new ActionRowBuilder().addComponents(tank, healer, dps, reserve, leave);
}

function raidLanguageRow(language = 'tr', disabled = false) {
    const menu = new StringSelectMenuBuilder()
        .setCustomId('raid_language')
        .setPlaceholder(t('en', 'language.placeholder'))
        .setDisabled(disabled)
        .addOptions(
            { label: t('en', 'language.automatic'), value: 'auto', emoji: '🌐' },
            { label: 'Türkçe', value: 'tr', emoji: '🇹🇷' },
            { label: 'English', value: 'en', emoji: '🇬🇧' }
        );
    return new ActionRowBuilder().addComponents(menu);
}

function monthOptions(language) {
    return Array.from({ length: 12 }, (_, index) => ({ label: t(language, `raid.month.${index + 1}`), value: String(index) }));
}

function dayMenus(data = {}, language = 'tr') {
    const selected = data.gun ? t(language, 'raid.creation.selected_day', { day: data.gun }) : null;
    return [
        new StringSelectMenuBuilder().setCustomId('raid_date_day_1').setPlaceholder(selected || t(language, 'raid.creation.day_first')).addOptions(gunListesi.slice(0, 16)),
        new StringSelectMenuBuilder().setCustomId('raid_date_day_2').setPlaceholder(selected || t(language, 'raid.creation.day_second')).addOptions(gunListesi.slice(16))
    ];
}

function dateComponents(data = {}, language = 'tr') {
    const months = monthOptions(language);
    const [first, second] = dayMenus(data, language);
    const month = new StringSelectMenuBuilder()
        .setCustomId('raid_date_month')
        .setPlaceholder(data.ay !== null && data.ay !== undefined ? t(language, 'raid.creation.selected_month', { month: months.find(item => item.value === data.ay)?.label }) : t(language, 'raid.creation.month'))
        .addOptions(months);
    return [
        new ActionRowBuilder().addComponents(first),
        new ActionRowBuilder().addComponents(second),
        new ActionRowBuilder().addComponents(month)
    ];
}

function privateReply(interaction, payload) {
    return interaction.reply(interaction.guildId ? { ...payload, flags: [64] } : payload);
}

async function fetchRaidMessage(client, messageId, raid, fallbackChannelId = null) {
    const channelIds = [raid.channelId, fallbackChannelId].filter((value, index, array) => value && array.indexOf(value) === index);
    const errors = [];
    for (const channelId of channelIds) {
        try {
            const channel = await client.channels.fetch(channelId);
            if (channel?.messages) return await channel.messages.fetch(String(messageId));
        } catch (error) {
            errors.push(error);
        }
    }
    const error = new Error('Raid mesajı bulunamadı.');
    const lastError = errors.at(-1);
    if (lastError?.code !== undefined) error.code = lastError.code;
    if (lastError?.status !== undefined) error.status = lastError.status;
    error.cause = lastError;
    throw error;
}

function kayipDiscordKaynagiHatasi(error) {
    return [10003, 10008].includes(Number(error?.code)) || Number(error?.status) === 404;
}

async function raidMesajininVarliginiDogrula(client, messageId, raid, maxAgeMs = Infinity) {
    const normalizedId = String(messageId);
    const lastVerifiedAt = dogrulanmisRaidMesajlari.get(normalizedId);
    if (lastVerifiedAt !== undefined && Date.now() - lastVerifiedAt <= maxAgeMs) return true;

    try {
        await fetchRaidMessage(client, normalizedId, raid);
        dogrulanmisRaidMesajlari.set(normalizedId, Date.now());
        return true;
    } catch (error) {
        if (kayipDiscordKaynagiHatasi(error)) {
            raidMesajiSilindi(normalizedId);
            console.log(`🗑️ Silinmiş raid kartı kayıtlardan kaldırıldı: ${normalizedId}`);
        } else {
            console.error(`Raid kartının varlığı doğrulanamadı (${normalizedId}):`, error.message);
        }
        return false;
    }
}

async function updateRaidCard(client, messageId, raid, fallbackChannelId = null) {
    try {
        const message = await fetchRaidMessage(client, messageId, raid, fallbackChannelId);
        const language = raidLanguage(raid);
        const closed = isRaidClosed(raid);
        await sendEmojiSafe(message, 'edit', { embeds: [raidEmbedOlustur(raid, language)], components: [raidButtonRow(closed, language)] }, { client, channel: message.channel });
        return message;
    } catch (error) {
        console.error(`Raid kartı güncellenemedi (${messageId}):`, error.message);
        return null;
    }
}

function findAndRemoveParticipant(raid, userId) {
    const targets = [
        ['tanklar', 'tank'],
        ['healerlar', 'heal'],
        ['dpsler', 'dps'],
        ['yedekler', 'yedek']
    ];
    let removed = null;
    for (const [listName, role] of targets) {
        const next = [];
        for (const player of raid[listName]) {
            if (String(player.userId) === String(userId)) removed = { player, listName, role };
            else next.push(player);
        }
        raid[listName] = next;
    }
    return removed;
}

function displayNameFromInteraction(interaction, user) {
    return interaction.member?.displayName || user.globalName || user.displayName || user.username || user.tag || `Oyuncu ${user.id}`;
}

function registerParticipant(raid, user, displayName, requestedRole, className, inventory, options = {}) {
    normalizeRaid(raid);
    const existing = findAndRemoveParticipant(raid, user.id);
    const order = existing?.player?.sira || raid.siradakiSira++;
    let actualRole = requestedRole;
    const dpsLimitReached = requestedRole === 'dps' && existing?.role !== 'dps' && raid.dpsler.length >= dpsLimitForRaid(raid);

    if (options.preservePlacement && existing) {
        actualRole = existing.role === 'yedek' ? 'yedek' : existing.role;
    } else if (requestedRole !== 'yedek' && (mainCount(raid) >= raid.capacity || dpsLimitReached)) {
        actualRole = 'yedek';
    }

    const record = {
        userId: String(user.id),
        mention: `<@${user.id}>`,
        displayName,
        klas: className,
        klasEmoji: classEmoji(className),
        role: actualRole,
        intendedRole: requestedRole,
        inventory: normalizeInventory(inventory),
        sira: order
    };

    if (actualRole === 'tank') raid.tanklar.push(record);
    else if (actualRole === 'heal') raid.healerlar.push(record);
    else if (actualRole === 'dps') raid.dpsler.push(record);
    else raid.yedekler.push(record);

    markPlanDirty(raid);
    return { record, overflow: actualRole === 'yedek' && requestedRole !== 'yedek', dpsLimitReached, existing };
}

function profileFlow(session) {
    return session.role === 'dps'
        ? ['artifacts', 'mounts', 'companions']
        : ['artifacts', 'mounts', 'companions', 'auras'];
}

function inventoryMenu(category, selected = [], role = null, language = 'tr') {
    const titles = {
        artifacts: t(language, 'raid.inventory.artifacts'),
        mounts: t(language, 'raid.inventory.mounts'),
        companions: t(language, 'raid.inventory.companions'),
        auras: t(language, 'raid.inventory.auras')
    };
    const itemOptions = selectOptions(category, { role });
    const visibleValues = new Set(itemOptions.map(option => option.value));
    const visibleSelected = selected.filter(value => visibleValues.has(value));
    const options = [
        { label: t(language, 'raid.inventory.none'), value: NONE_VALUE, emoji: '🚫', default: visibleSelected.length === 0 },
        ...itemOptions.map(option => ({
            ...option,
            default: visibleSelected.includes(option.value)
        }))
    ];
    const selectedSuffix = visibleSelected.length ? t(language, 'raid.registration.selected_count', { count: visibleSelected.length }) : '';
    return new StringSelectMenuBuilder()
        .setCustomId(`raid_profile_${category}`)
        .setPlaceholder(`${titles[category]}${selectedSuffix}`)
        .setMinValues(1)
        .setMaxValues(options.length)
        .addOptions(options);
}

function selectionValues(interaction) {
    return interaction.values.includes(NONE_VALUE)
        ? interaction.values.filter(value => value !== NONE_VALUE)
        : [...interaction.values];
}

function mergeRoleFilteredSelection(session, category, selectedValues) {
    if (category !== 'mounts' || !['dps', 'tank', 'heal'].includes(session.role)) return selectedValues;
    const visibleValues = new Set(selectOptions(category, { role: session.role }).map(option => option.value));
    const hiddenOwnedValues = session.inventory.mounts.filter(value => !visibleValues.has(value));
    return [...new Set([...hiddenOwnedValues, ...selectedValues])];
}

function profileNavigationRow(session, category) {
    const language = session.language || 'tr';
    const flow = profileFlow(session);
    const index = flow.indexOf(category);
    const buttons = [];
    if (index > 0) {
        buttons.push(
            new ButtonBuilder()
                .setCustomId(`raid_profile_back_${category}`)
                .setLabel(t(language, 'common.back'))
                .setStyle(ButtonStyle.Secondary)
        );
    }
    buttons.push(
        new ButtonBuilder()
            .setCustomId('raid_profile_cancel')
            .setLabel(t(language, 'common.cancel'))
            .setStyle(ButtonStyle.Secondary)
    );
    return new ActionRowBuilder().addComponents(buttons);
}

function profileStepPayload(session, category) {
    const language = session.language || 'tr';
    const flow = profileFlow(session);
    const step = Math.max(0, flow.indexOf(category)) + 1;
    const mountHint = category === 'mounts'
        ? session.role === 'dps'
            ? t(language, 'raid.registration.mount_hint_dps')
            : session.role === 'tank' || session.role === 'heal'
                ? t(language, 'raid.registration.mount_hint_support')
                : ''
        : '';
    const payload = {
        content: `${t(language, 'raid.registration.profile_title', { className: session.className, step, total: flow.length })}\n${t(language, 'raid.registration.profile_instruction', { category: t(language, `raid.registration.category.${category}`) })}${session.forceProfileRefresh ? `\n${t(language, 'raid.registration.profile_refresh_once')}` : ''}${mountHint}`,
        components: [
            new ActionRowBuilder().addComponents(inventoryMenu(category, session.inventory[category], session.role, language)),
            profileNavigationRow(session, category)
        ]
    };
    if (category === 'auras') {
        payload.embeds = [new EmbedBuilder().setColor('#151922').setImage('attachment://profile-aura-guide.png')];
        payload.files = [new AttachmentBuilder(path.join(__dirname, 'assets', 'raid', 'auras', 'profile-aura-guide.png'), { name: 'profile-aura-guide.png' })];
    }
    return payload;
}

function profileReviewPayload(session) {
    const language = session.language || 'tr';
    const lines = profileFlow(session).map(category => {
        let values = session.inventory[category] || [];
        if (category === 'mounts') {
            const visible = new Set(selectOptions('mounts', { role: session.role }).map(option => option.value));
            values = values.filter(value => visible.has(value));
        }
        const summary = values.length ? values.join(', ') : t(language, 'common.none');
        return `**${t(language, `raid.registration.category.${category}`)} (${values.length}):** ${summary}`;
    });
    return {
        content: `${t(language, 'raid.registration.review_title', { className: session.className })}\n${lines.join('\n')}\n\n${t(language, 'raid.registration.review_instruction')}`,
        components: [new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('raid_profile_confirm')
                .setLabel(t(language, 'raid.registration.save_join'))
                .setStyle(ButtonStyle.Success),
            new ButtonBuilder()
                .setCustomId('raid_profile_review_back')
                .setLabel(t(language, 'common.back'))
                .setStyle(ButtonStyle.Secondary),
            new ButtonBuilder()
                .setCustomId('raid_profile_cancel')
                .setLabel(t(language, 'common.cancel'))
                .setStyle(ButtonStyle.Secondary)
        )]
    };
}

async function startProfileSelection(interaction, session, useUpdate = true) {
    profilSecimHafizasi.set(interaction.user.id, session);
    const payload = profileStepPayload(session, 'artifacts');
    return useUpdate ? interaction.update(payload) : privateReply(interaction, payload);
}

function profileUpdateButton(role, messageId, language = 'tr') {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`raid_profile_update_${role}_${messageId}`)
            .setLabel(t(language, 'raid.registration.profile_update'))
            .setStyle(ButtonStyle.Secondary)
    );
}

async function completeRegistration(interaction, session, profileWasLoaded = false) {
    const language = session.language || interactionLanguage(interaction);
    const raid = raidHafizasi.get(String(session.messageId));
    if (!raid || isRaidClosed(raid)) {
        profilSecimHafizasi.delete(interaction.user.id);
        return interaction.update({ content: t(language, 'raid.registration.closed'), components: [] });
    }

    const profile = normalizeInventory(session.inventory);
    saveProfile(interaction.user.id, session.className, profile);
    const result = registerParticipant(
        raid,
        interaction.user,
        session.displayName || displayNameFromInteraction(interaction, interaction.user),
        session.role,
        session.className,
        profile,
        { preservePlacement: session.preservePlacement }
    );
    saveRaid(session.messageId, raid);
    await updateRaidCard(interaction.client, session.messageId, raid, interaction.channelId);
    if (!session.preservePlacement) {
        await sendRegistrationReminder(interaction.client, session.messageId, raid, interaction.user, session.role, result.record.role === 'yedek');
    }
    profilSecimHafizasi.delete(interaction.user.id);

    const message = result.overflow
        ? t(language, result.dpsLimitReached ? 'raid.registration.dps_overflow' : 'raid.registration.overflow', { capacity: result.dpsLimitReached ? dpsLimitForRaid(raid) : raid.capacity, role: roleLabel(language, session.role) })
        : t(language, 'raid.registration.success', {
            className: session.className,
            profileNote: t(language, profileWasLoaded ? 'raid.registration.profile_loaded' : 'raid.registration.profile_saved')
        });

    return interaction.update({
        content: message,
        components: [profileUpdateButton(session.role, session.messageId, language)]
    });
}

function findParticipant(raid, userId) {
    return [...raid.tanklar, ...raid.healerlar, ...raid.dpsler, ...raid.yedekler]
        .find(player => String(player.userId) === String(userId)) || null;
}

function findReserveCandidate(raid, role) {
    if (!hasRaidRoleSpace(raid, role)) return null;
    const ordered = [...raid.yedekler].sort((a, b) => (Number(a.sira) || 9999) - (Number(b.sira) || 9999));
    return ordered.find(player => player.intendedRole === role) || ordered[0] || null;
}

function reserveApprovalRow(messageId, language = 'tr') {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`raid_reserve_accept_${messageId}`).setLabel(t(language, 'raid.reserve.approve')).setStyle(ButtonStyle.Success),
        new ButtonBuilder().setCustomId(`raid_reserve_other_${messageId}`).setLabel(t(language, 'raid.reserve.other')).setStyle(ButtonStyle.Primary),
        new ButtonBuilder().setCustomId(`raid_reserve_empty_${messageId}`).setLabel(t(language, 'raid.reserve.empty')).setStyle(ButtonStyle.Secondary)
    );
}

async function promoteReserve(client, messageId, selectedUserId = null) {
    const raid = raidHafizasi.get(String(messageId));
    if (!raid || !raid.pendingReserve || !hasRaidRoleSpace(raid, raid.pendingReserve.role)) return null;
    const candidateId = selectedUserId || raid.pendingReserve.candidateUserId;
    const candidateIndex = raid.yedekler.findIndex(player => String(player.userId) === String(candidateId));
    if (candidateIndex < 0) {
        raid.pendingReserve = null;
        saveRaid(messageId, raid);
        return null;
    }

    const [candidate] = raid.yedekler.splice(candidateIndex, 1);
    const role = raid.pendingReserve.role;
    candidate.role = role;
    candidate.intendedRole = role;
    if (role === 'tank') raid.tanklar.push(candidate);
    else if (role === 'heal') raid.healerlar.push(candidate);
    else raid.dpsler.push(candidate);
    raid.pendingReserve = null;
    markPlanDirty(raid);
    saveRaid(messageId, raid);
    await updateRaidCard(client, messageId, raid);

    try {
        const user = await client.users.fetch(candidate.userId);
        const language = languageForUser(candidate.userId, { guildId: raid.guildId });
        await user.send(t(language, 'raid.reserve.promoted_dm', { raidName: raid.zindan, role: roleLabel(language, role) }));
    } catch (error) {
        console.warn(`Reserve promotion DM failed (${candidate.userId}):`, error.message);
    }
    return candidate;
}

async function requestReserveApproval(client, messageId, raid, role) {
    const candidate = findReserveCandidate(raid, role);
    if (!candidate) return { candidate: null, approvalSent: false };
    raid.pendingReserve = {
        role,
        candidateUserId: candidate.userId
    };
    saveRaid(messageId, raid);

    try {
        if (!raid.creatorId) throw new Error('Raid lideri bilinmiyor.');
        const leader = await client.users.fetch(raid.creatorId);
        const language = languageForUser(raid.creatorId, { guildId: raid.guildId });
        await leader.send({
            content: t(language, 'raid.reserve.request', { raidName: raid.zindan, role: roleLabel(language, role), player: candidate.mention }),
            components: [reserveApprovalRow(messageId, language)]
        });
        return { candidate, approvalSent: true };
    } catch (error) {
        console.warn(`Reserve approval DM failed (${messageId}); slot remains empty pending leader approval:`, error.message);
        return { candidate, approvalSent: false };
    }
}

function attendanceRosterSnapshot(raid) {
    return mainParticipants(raid)
        .filter(player => player.userId)
        .map(player => ({
            userId: String(player.userId),
            mention: player.mention || `<@${player.userId}>`,
            displayName: player.displayName || player.klas || `Oyuncu ${player.userId}`,
            role: player.role,
            klas: player.klas || null
        }));
}

const attendanceInProgress = new Set();
const attendanceText = key => `${t('tr', `raid.attendance.ui.${key}`)} / ${t('en', `raid.attendance.ui.${key}`)}`;
const attendanceLines = key => `**${t('tr', `raid.attendance.ui.${key}`)}**\n*${t('en', `raid.attendance.ui.${key}`)}*`;

function buildAttendanceEmbed(client, raid, roster, { selected = false, page = 0 } = {}) {
    const completed = raid.attendanceCompleted;
    const timestamp = Number(raid.unixZamani);
    const date = timestamp > 0 && Number.isFinite(new Date(timestamp * 1000).getTime())
        ? formatDiscordTimestamp(timestamp, 'F') : '—';
    const name = String(raid.zindan || raid.zindanKodu || 'Raid').slice(0, 256).replace(/^(.+?)\s+\((.+)\)$/, '$1 – $2');
    const embed = new EmbedBuilder().setColor('#5865F2')
        .setTitle(attendanceText(completed ? 'completed' : 'title'))
        .setDescription(`**${name}**\n\n${attendanceLines(completed ? 'recorded' : selected ? 'review' : 'intro')}`)
        .addFields(
            { name: attendanceText('time'), value: date },
            { name: attendanceText('roster'), value: String(roster.length), inline: true }
        );
    const avatar = client.user?.displayAvatarURL?.({ extension: 'png', size: 64 });
    embed.setAuthor({ name: 'Anka Bot', ...(avatar ? { iconURL: avatar } : {}) });
    if (completed) {
        const result = raid.attendanceResult || {};
        embed.addFields(
            { name: attendanceText('present'), value: String(result.presentUserIds?.length || 0), inline: true },
            { name: attendanceText('absent'), value: String(result.absentUserIds?.length || 0), inline: true }
        );
    } else {
        const absentIds = new Set(raid.attendanceDraftAbsentIds || []);
        const absent = roster.filter(player => absentIds.has(String(player.userId)));
        const playerLines = absent.map(player => `• ${player.mention || `<@${player.userId}>`} — ${String(player.displayName || player.userId).slice(0, 100)}`);
        // Keep the confirmation list inside one field, including on large legacy rosters.
        let list = '';
        let shown = 0;
        for (const line of playerLines) {
            if (list.length + line.length + 1 > 800) break;
            list += `${list ? '\n' : ''}${line}`;
            shown++;
        }
        if (shown < absent.length) list += `\n${t('tr', 'raid.attendance.ui.more', { count: absent.length - shown })}\n*${t('en', 'raid.attendance.ui.more', { count: absent.length - shown })}*`;
        embed.addFields(
            { name: `${attendanceText('absent')}${absent.length ? ` · ${absent.length}` : ''}`, value: selected ? list || attendanceLines('none') : attendanceLines('select') },
            { name: '\u200b', value: attendanceLines('notice') }
        );
        if (roster.length > 25) embed.setFooter({ text: `${attendanceText('page')} ${page + 1}/${Math.ceil(roster.length / 25)}` });
    }
    return embed;
}

function attendancePromptComponents(messageId, roster, language = 'tr', page = 0, absentIds = []) {
    if (!roster.length) return [];
    const pageCount = Math.ceil(roster.length / 25);
    page = Math.min(Math.max(0, page), pageCount - 1);
    const visible = roster.slice(page * 25, (page + 1) * 25);
    const menu = new StringSelectMenuBuilder()
        .setCustomId(`raid_attendance_absent_${messageId}${page ? `_${page}` : ''}`)
        .setPlaceholder(t('en', 'raid.attendance.ui.select_placeholder'))
        .setMinValues(pageCount > 1 ? 0 : 1)
        .setMaxValues(visible.length)
        .addOptions(visible.map(player => ({
            label: String(player.displayName || player.userId).substring(0, 100),
            value: String(player.userId),
            default: absentIds.includes(String(player.userId)),
            description: `${player.role === 'heal' ? 'HEALER' : String(player.role || '—').toUpperCase()}${player.klas ? ` • ${player.klas}` : ''}`.substring(0, 100)
        })));
    const allPresent = new ButtonBuilder()
        .setCustomId(`raid_attendance_all_${messageId}`)
        .setLabel(t('en', 'raid.attendance.ui.all_present'))
        .setStyle(ButtonStyle.Success);
    const components = [
        new ActionRowBuilder().addComponents(menu),
        new ActionRowBuilder().addComponents(allPresent)
    ];
    if (pageCount > 1) {
        components[1].addComponents(
            new ButtonBuilder().setCustomId(`raid_attendance_page_${messageId}_${Math.max(0, page - 1)}`).setLabel(t('en', 'raid.attendance.ui.previous')).setStyle(ButtonStyle.Secondary).setDisabled(page === 0),
            new ButtonBuilder().setCustomId(`raid_attendance_page_${messageId}_${Math.min(pageCount - 1, page + 1)}`).setLabel(t('en', 'raid.attendance.ui.next')).setStyle(ButtonStyle.Secondary).setDisabled(page === pageCount - 1)
        );
        if (absentIds.length) components.push(attendanceConfirmRow(messageId));
    }
    return components;
}

function attendanceConfirmRow(messageId, language = 'tr') {
    return new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`raid_attendance_confirm_${messageId}`).setLabel(attendanceText('confirm')).setStyle(ButtonStyle.Danger),
        new ButtonBuilder().setCustomId(`raid_attendance_reset_${messageId}`).setLabel(attendanceText('reset')).setStyle(ButtonStyle.Secondary)
    );
}

async function sendAttendancePrompt(client, messageId, raid) {
    if (raid.attendancePromptSent || raid.attendanceCompleted) return true;
    const roster = attendanceRosterSnapshot(raid);
    raid.attendanceRoster = roster;
    raid.attendanceDraftAbsentIds = [];

    if (!roster.length) {
        raid.attendancePromptSent = true;
        raid.attendanceCompleted = true;
        raid.attendanceResult = { completedAt: Date.now(), absentUserIds: [], presentUserIds: [] };
        saveRaid(messageId, raid);
        return true;
    }

    let sent = false;
    try {
        if (!raid.creatorId) throw new Error('Raid lideri bilinmiyor.');
        const leader = await client.users.fetch(raid.creatorId);
        await leader.send({ embeds: [buildAttendanceEmbed(client, raid, roster)], components: attendancePromptComponents(messageId, roster) });
        sent = true;
    } catch (error) {
        console.warn(`Attendance DM failed (${messageId}); falling back to channel:`, error.message);
        try {
            const channel = await client.channels.fetch(raid.channelId);
            if (channel?.send) {
                await channel.send({
                    content: raid.creatorMention || (raid.creatorId ? `<@${raid.creatorId}>` : undefined),
                    embeds: [buildAttendanceEmbed(client, raid, roster)],
                    components: attendancePromptComponents(messageId, roster),
                    allowedMentions: raid.creatorId ? { users: [String(raid.creatorId)] } : undefined
                });
                sent = true;
            }
        } catch (error) {
            console.error(`Raid yoklaması gönderilemedi (${messageId}):`, error.message);
        }
    }
    if (sent) {
        raid.attendancePromptSent = true;
        saveRaid(messageId, raid);
    }
    return sent;
}

function buildAbsenceWarningEmbed(client, player, raid, result) {
    const consequence = language => {
        if (result.penaltyTriggered) {
            return t(language, 'raid.attendance.penalty_triggered', {
                extra: result.pendingPenalties > 1 ? `\n${language === 'tr' ? 'Toplam bekleyen raid cezanız' : 'Total pending raid penalties'}: **${result.pendingPenalties}**` : ''
            });
        }
        return t(language, 'raid.attendance.penalty_pending', { strikes: result.strikeCount, remaining: 3 - result.strikeCount });
    };
    // Existing consequence wording and counters are preserved; only formatting changes.
    const tr = consequence('tr').replace(/\*\*/g, '').slice(0, 480);
    const en = consequence('en').replace(/\*\*/g, '').slice(0, 480);
    return buildRaidNotificationEmbed(client, raid, player, 'absence')
        .setTitle('Raid Katılım Uyarısı')
        .setDescription('*Raid Attendance Warning*\n\n**Kayıtlı olduğunuz bu etkinlikte raid lideri tarafından gelmedi olarak işaretlendiniz.**\n*The raid leader marked you as absent from this event after you signed up.*')
        .addFields(
            { name: '\u200b', value: `**Durum** / Status\n**${tr}**\n*${en}*` },
            { name: '\u200b', value: `**Toplam Devamsızlık** / Total Absences\n${String(result.totalAbsences ?? '—').slice(0, 60)}` },
            { name: '\u200b', value: '**Beklenmedik durumlar yaşanabileceğini anlıyoruz. Raid kadrosunu güvenilir şekilde oluşturabilmek için katılımı takip ediyoruz.**\n*We understand that unexpected situations can occur. We track attendance to organize the raid roster reliably.*' }
        );
}

async function sendAbsenceWarning(client, player, raid, result) {
    try {
        const user = await client.users.fetch(player.userId);
        await user.send({ embeds: [buildAbsenceWarningEmbed(client, player, raid, result)] });
    } catch (error) {
        console.warn(`Absence warning DM failed (${player.userId}):`, error.message);
    }
}

async function finalizeAttendance(client, messageId, raid, absentUserIds = []) {
    if (raid.attendanceCompleted) return { alreadyCompleted: true, absent: [], present: [] };
    const roster = Array.isArray(raid.attendanceRoster) && raid.attendanceRoster.length
        ? raid.attendanceRoster
        : attendanceRosterSnapshot(raid);
    const rosterIds = new Set(roster.map(player => String(player.userId)));
    const absentIds = [...new Set(absentUserIds.map(String))].filter(id => rosterIds.has(id));
    const absentSet = new Set(absentIds);
    const absent = roster.filter(player => absentSet.has(String(player.userId)));
    const present = roster.filter(player => !absentSet.has(String(player.userId)));
    const absenceResults = [];

    for (const player of absent) {
        const result = absenceApplied(player.userId, raid, messageId);
        absenceResults.push({ player, result });
        await sendAbsenceWarning(client, player, raid, result);
    }

    raid.attendanceCompleted = true;
    raid.attendanceDraftAbsentIds = [];
    raid.attendanceResult = {
        completedAt: Date.now(),
        absentUserIds: absentIds,
        presentUserIds: present.map(player => String(player.userId))
    };
    saveRaid(messageId, raid);
    return { alreadyCompleted: false, absent, present, absenceResults };
}

function buildRaidNotificationEmbed(client, raid, player, variant = 'signup') {
    const manual = variant === true || variant === 'manual';
    const timestamp = Number(raid.unixZamani);
    const date = new Date(timestamp * 1000);
    const hasDate = timestamp > 0 && Number.isFinite(date.getTime());
    // unixZamani already represents the organizer's raid time as an instant.
    // Discord localizes timestamps for each reader; no second UTC+3 conversion.
    const dateText = hasDate ? formatDiscordTimestamp(timestamp, 'D') : '—';
    const timeText = hasDate ? formatDiscordTimestamp(timestamp, 't') : '—';
    const role = ['tank', 'heal', 'dps', 'yedek'].includes(player.role) ? player.role : null;
    const roleTr = role ? roleLabel('tr', role) : '—';
    const roleEn = role ? roleLabel('en', role) : '—';
    // Field names are always bold in Discord. Put bilingual labels in values
    // so only the Turkish label is bold and the actual information is regular.
    const field = (tr, en, value, inline = true) => ({
        name: '\u200b', value: `**${tr}**${en ? ` / ${en}` : ''}\n${value}`.slice(0, 1024), inline
    });
    const spacer = { name: '\u200b', value: '\u200b', inline: true };
    const embed = new EmbedBuilder()
        .setColor('#E58A3B')
        .setTitle(manual ? "Raid'e Eklendiniz!" : 'Kayıt Başarılı')
        .setDescription(manual
            ? '*You Have Been Added to a Raid!*\n\n**Bir raid lideri tarafından aşağıdaki organizasyona manuel olarak eklendiniz.**\n*You have been manually added to the following raid by a raid leader.*'
            : '*Signup Confirmed*\n\n**Aşağıdaki organizasyona kaydınız alındı.**\n*Your signup for the following raid has been confirmed.*')
        .addFields(
            field('Raid', null, String(raid.zindan || raid.zindanKodu || '—')),
            field('Rol', 'Role', roleTr === roleEn ? roleTr : `${roleTr}\n*${roleEn}*`),
            spacer,
            field('Tarih', 'Date', dateText),
            field('Saat', 'Time', timeText),
            spacer
        );
    if (manual) {
        embed.addFields({ name: '\u200b', value: '**Lütfen raid saatinde hazır olun.**\n*Please be ready at the scheduled raid time.*' });
    } else if (variant !== 'absence') {
        embed.addFields(
            field('Kalan', 'Time Left', hasDate ? formatDiscordTimestamp(timestamp, 'R') : '—', false),
            { name: '\u200b', value: '⚠️ **15 dakika önce hazır olun.**\n*Please be ready 15 minutes early.*\n\n⚠️ **Katılmayan oyuncular yoklamada işaretlenebilir.**\n*No-shows may be marked absent.*' }
        );
    }
    const avatar = client.user?.displayAvatarURL?.({ extension: 'png', size: 128, forceStatic: true });
    return embed.setFooter({ text: 'AnkaBot • Raid Notification', ...(avatar ? { iconURL: avatar } : {}) });
}

function buildManualRaidAddEmbed(client, messageId, raid, player) {
    return buildRaidNotificationEmbed(client, raid, player, true);
}

function manualRaidLinkRow(messageId, raidMessage) {
    // The fetched Discord Message is authoritative, even for legacy records
    // whose stored guild/channel IDs no longer match the actual message.
    const url = raidMessage?.url;
    const match = typeof url === 'string' && url.match(/^https:\/\/discord\.com\/channels\/(\d{17,20})\/(\d{17,20})\/(\d{17,20})$/);
    if (!match || match[3] !== String(messageId) || String(raidMessage.id) !== String(messageId)) return null;
    return new ActionRowBuilder().addComponents(new ButtonBuilder()
        .setStyle(ButtonStyle.Link).setLabel("Raid'e Git / View Raid").setURL(url));
}

async function sendManualRaidAddNotification(client, messageId, raid, user, registration, raidMessage = null) {
    // Called only after saveRaid succeeds. Existing records (including reserves) are updates.
    if (registration.existing || !/^\d{17,20}$/.test(String(user?.id || ''))
        || String(registration.record?.userId) !== String(user.id) || user.bot || typeof user.send !== 'function') {
        return 'skipped';
    }
    try {
        const embed = buildManualRaidAddEmbed(client, messageId, raid, registration.record);
        const linkRow = manualRaidLinkRow(messageId, raidMessage);
        await user.send({ embeds: [embed], ...(linkRow ? { components: [linkRow] } : {}) });
        return 'sent';
    } catch (error) {
        const permanent = [50007, 50013, 10013].includes(Number(error.code));
        const transient = error.status === 429 || error.status >= 500
            || ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(error.code);
        const kind = permanent ? 'permanent' : transient ? 'transient' : 'unknown';
        console.warn(`Manual raid add DM failed (raid=${messageId}, user=${user.id}, kind=${kind}, code=${error.code || error.status || 'unknown'}):`, error.message);
        // No retry: an uncertain API response must not produce duplicate notifications.
        return 'failed';
    }
}

async function sendRegistrationReminder(client, messageId, raid, user, role, isReserve = false) {
    const userId = String(user.id);
    if (raid.registrationReminderSentUsers.includes(userId)) return false;
    try {
        const selectedRole = isReserve ? 'yedek' : role;
        const embed = buildRaidNotificationEmbed(client, raid, { role: selectedRole });
        await user.send({ embeds: [embed] });
        raid.registrationReminderSentUsers.push(userId);
        raid.registrationReminderSentUsers = raid.registrationReminderSentUsers.slice(-100);
        saveRaid(messageId, raid);
        return true;
    } catch (error) {
        console.warn(`Registration reminder DM failed (${userId}):`, error.message);
        return false;
    }
}

function generatePlan(raid, language = raidLanguage(raid)) {
    const plan = assignRaid(raid, mainParticipants(raid), raid.planOverrides, language);
    raid.plan = plan;
    raid.planRosterFingerprint = rosterFingerprint(raid);
    return plan;
}

const leaderReview = createLeaderReview({
    getRaid: messageId => raidHafizasi.get(String(messageId)),
    canManage: leaderOwnsRaid,
    isClosed: raid => raid.kapandi || isRaidClosed(raid),
    fingerprint: raid => JSON.stringify({
        input: planInputFingerprint(raid),
        name: raid.zindan,
        capacity: raid.capacity,
        time: raid.unixZamani,
        players: mainParticipants(raid).map(player => [player.userId, player.displayName])
    }),
    title: raid => {
        const known = zindanListesi.find(item => item.value === raid.zindanKodu || item.value === raid.zindan);
        return !raid.zindan || raid.zindan === known?.value ? known?.label || raid.zindanKodu : raid.zindan;
    },
    generatePlans: raid => ({
        tr: generatePlan(raid, 'tr'),
        en: assignRaid(raid, mainParticipants(raid), raid.planOverrides, 'en')
    }),
    render: (client, raid, plan) => renderRaidTable(raid, plan, { language: 'tr', botUser: client.user }),
    save: saveRaid,
    share: (client, id, raid, prepared) => sendFinalPlan(client, id, raid, 'manual', prepared),
    openEditor: async (interaction, messageId, raid) => {
        const language = interactionLanguage(interaction);
        if (!mainParticipants(raid).length) {
            await privateReply(interaction, { content: t(language, 'raid.plan.no_players') });
            return null;
        }
        await privateReply(interaction, {
            content: t(language, 'raid.plan.choose_player'),
            components: [new ActionRowBuilder().addComponents(planPlayerMenu(messageId, raid, language))]
        });
        return interaction.fetchReply();
    },
    setAssignment: (raid, userId, category, value) => {
        setRaidOverride(raid, mainParticipants(raid), userId, category, value === NONE_VALUE ? null : value);
        raid.planApproved = false;
        raid.planNeedsRefresh = true;
    }
});

async function sendDraft(client, messageId, raid, reasonKey = null) {
    return leaderReview.sendDraft(client, messageId, raid);
}

async function sendFinalPlan(client, messageId, raid, phase = 'initial', prepared = null) {
    const language = raidLanguage(raid);
    const plan = prepared?.plan || generatePlan(raid, language);
    const status = t(language, raid.planApproved ? 'raid.table.approved' : 'raid.table.auto');
    const image = prepared?.image || await renderRaidTable(raid, plan, { status, language, botUser: client.user });
    const phaseDetails = {
        manual: {
            heading: t(language, 'raid.plan.manual_share'),
            fileSuffix: 'updated-plan'
        },
        initial: {
            heading: t(language, 'raid.plan.initial'),
            fileSuffix: 'plan'
        },
        checkpoint: {
            heading: t(language, 'raid.plan.checkpoint'),
            fileSuffix: 'plan-5dk'
        },
        kickoff: {
            heading: t(language, 'raid.plan.kickoff'),
            fileSuffix: 'nihai-plan'
        }
    }[phase] || {
        heading: t(language, 'raid.plan.initial'),
        fileSuffix: 'plan'
    };
    const attachment = new AttachmentBuilder(image, {
        name: `anka-${String(raid.zindanKodu || 'raid').toLowerCase()}-${phaseDetails.fileSuffix}.png`
    });
    const users = plan.rows.map(row => row.userId).filter(Boolean);
    const mentions = users.map(userId => `<@${userId}>`).join(' ');
    const channel = await client.channels.fetch(raid.channelId);
    if (!channel?.send) throw new Error('Raid kanalı bulunamadı.');
    if (phase === 'manual' && (!prepared?.isCurrent() || raid.published === false || isRaidClosed(raid))) throw new Error('Raid plan changed before sharing');

    const content = `${phaseDetails.heading}\n${mentions}`.trim();
    const message = await channel.send({
        content,
        files: [attachment],
        allowedMentions: phase === 'manual' ? { parse: [] } : { users },
        ...(phase === 'manual' ? { nonce: createHash('sha256').update(`${messageId}:${prepared.fingerprint}`).digest('hex').slice(0, 24), enforceNonce: true } : {})
    });
    // Explicit sharing does not consume the automatic T-15/T-5/kickoff steps.
    if (phase === 'manual') return message;
    raid.finalSent = true;
    if (phase === 'checkpoint') raid.fiveMinuteCheckpointSent = true;
    if (phase === 'kickoff') raid.kickoffFinalSent = true;
    raid.finalMessageId = message.id;
    raid.finalPlanFingerprint = planInputFingerprint(raid);
    raid.planNeedsRefresh = false;
    saveRaid(messageId, raid);
    return message;
}

function planPublicationAction(raid, secondsUntil) {
    const planChangedSincePublished = !raid.finalSent
        || raid.finalPlanFingerprint !== planInputFingerprint(raid);

    if (secondsUntil <= 0) {
        if (!raid.kapandi && !raid.kickoffFinalSent && planChangedSincePublished) return 'kickoff';
        return null;
    }

    if (secondsUntil <= CHECKPOINT_BEFORE_SECONDS) {
        if (raid.fiveMinuteCheckpointSent) return null;
        return planChangedSincePublished ? 'checkpoint' : 'mark-checkpoint';
    }

    if (secondsUntil <= FINAL_BEFORE_SECONDS && !raid.finalSent) return 'initial';
    return null;
}

function leaderOwnsRaid(interaction, raid) {
    if (!raid) return false;
    if (raid.creatorId) return String(raid.creatorId) === String(interaction.user.id);
    return Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

function planPlayerMenu(messageId, raid, language = 'tr') {
    const options = mainParticipants(raid).map(player => ({
        label: String(player.displayName || player.klas || 'Oyuncu').substring(0, 100),
        value: String(player.userId),
        description: `${player.role === 'heal' ? 'HEALER' : player.role.toUpperCase()} • ${player.klas}`.substring(0, 100)
    }));
    return new StringSelectMenuBuilder()
        .setCustomId(`raid_plan_player_${messageId}`)
        .setPlaceholder(t(language, 'raid.plan.player_placeholder'))
        .addOptions(options);
}

function planCategoryMenu(messageId, userId, language = 'tr') {
    return new StringSelectMenuBuilder()
        .setCustomId(`raid_plan_category_${messageId}_${userId}`)
        .setPlaceholder(t(language, 'raid.plan.field_placeholder'))
        .addOptions(
            { label: t(language, 'raid.table.artifact'), value: 'artifact' },
            { label: t(language, 'raid.table.mount'), value: 'mount' },
            { label: t(language, 'raid.table.companion'), value: 'companion' },
            { label: t(language, 'raid.table.companion_power'), value: 'companionPower' },
            { label: t(language, 'raid.table.aura'), value: 'aura' }
        );
}

function planValueMenu(messageId, player, category, language = 'tr') {
    if (category === 'companionPower') {
        return new StringSelectMenuBuilder()
            .setCustomId(`raid_plan_value_${messageId}_${player.userId}_${category}`)
            .setPlaceholder(t(language, 'raid.plan.value_placeholder'))
            .addOptions(
                { label: t(language, 'raid.reserve.empty'), value: NONE_VALUE },
                ...COMPANION_POWERS.map(value => ({ label: value, value }))
            );
    }
    const inventoryKey = { artifact: 'artifacts', mount: 'mounts', companion: 'companions', aura: 'auras' }[category];
    const values = inventoryOf(player, inventoryKey);
    const options = [
        { label: t(language, 'raid.reserve.empty'), value: NONE_VALUE },
        ...values.slice(0, 24).map(value => ({ label: String(value).substring(0, 100), value: String(value).substring(0, 100) }))
    ];
    return new StringSelectMenuBuilder()
        .setCustomId(`raid_plan_value_${messageId}_${player.userId}_${category}`)
        .setPlaceholder(t(language, 'raid.plan.value_placeholder'))
        .addOptions(options);
}

async function schedulerTick(client) {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
        const nowSeconds = Math.floor(Date.now() / 1000);
        for (const [messageId, raid] of raidHafizasi.entries()) {
            normalizeRaid(raid);
            if (raid.published === false) continue;
            if (!await raidMesajininVarliginiDogrula(client, messageId, raid)) continue;

            const secondsUntil = Number(raid.unixZamani || 0) - nowSeconds;
            if (secondsUntil <= 0) {
                if (!await raidMesajininVarliginiDogrula(client, messageId, raid, 15_000)) continue;
                const publicationAction = planPublicationAction(raid, secondsUntil);
                if (publicationAction === 'kickoff') {
                    try {
                        await sendFinalPlan(client, messageId, raid, 'kickoff');
                    } catch (error) {
                        console.error(`Nihai raid planı gönderilemedi (${messageId}):`, error);
                    }
                }
                if (!raid.kapandi && secondsUntil >= -ATTENDANCE_GRACE_SECONDS && !raid.attendancePromptSent && !raid.attendanceCompleted) {
                    await sendAttendancePrompt(client, messageId, raid).catch(error => console.error(`Raid yoklaması gönderilemedi (${messageId}):`, error));
                }
                if (!raid.kapandi) {
                    raid.kapandi = true;
                    saveRaid(messageId, raid);
                    await updateRaidCard(client, messageId, raid);
                }
                continue;
            }

            const currentFingerprint = rosterFingerprint(raid);
            if (raid.planRosterFingerprint && currentFingerprint !== raid.planRosterFingerprint) raid.planNeedsRefresh = true;
            const shouldRefreshDraft = !raid.draftSent || raid.planNeedsRefresh;

            if (secondsUntil <= DRAFT_BEFORE_SECONDS
                && secondsUntil > FINAL_BEFORE_SECONDS
                && shouldRefreshDraft) {
                if (!await raidMesajininVarliginiDogrula(client, messageId, raid, 15_000)) continue;
                await sendDraft(client, messageId, raid, raid.draftSent ? 'raid.plan.reason_roster' : null);
            }

            const publicationAction = planPublicationAction(raid, secondsUntil);
            if (publicationAction === 'initial' || publicationAction === 'checkpoint') {
                if (!await raidMesajininVarliginiDogrula(client, messageId, raid, 15_000)) continue;
                await sendFinalPlan(client, messageId, raid, publicationAction);
            } else if (publicationAction === 'mark-checkpoint') {
                raid.fiveMinuteCheckpointSent = true;
                raid.planNeedsRefresh = false;
                saveRaid(messageId, raid);
            }
        }
    } catch (error) {
        console.error('Raid zamanlayıcısı hata verdi:', error);
    } finally {
        schedulerRunning = false;
    }
}

function raidZamanlayicisiniBaslat(client) {
    if (schedulerTimer) return;
    const tick = async () => { await publicationWorker.tick(client); await schedulerTick(client); };
    tick().catch(console.error);
    schedulerTimer = setInterval(() => tick().catch(console.error), 30_000);
    if (typeof schedulerTimer.unref === 'function') schedulerTimer.unref();
}

async function raidAutocompleteYonet(interaction) {
    if (!interaction.isAutocomplete()) return;
    const choices = raidAutocompleteChoices(
        [...raidHafizasi.entries()].filter(([, raid]) => !raid.guildId || String(raid.guildId) === String(interaction.guildId)),
        interaction.commandName,
        interaction.options.getFocused(),
        interactionLanguage(interaction)
    );
    await interaction.respond(choices).catch(error => {
        console.error('Raid otomatik tamamlama yanıtı gönderilemedi:', error.message);
    });
}

function raidMessageIdDesc(a, b) {
    if (/^\d+$/.test(String(a)) && /^\d+$/.test(String(b))) {
        const first = BigInt(a);
        const second = BigInt(b);
        return first === second ? 0 : first > second ? -1 : 1;
    }
    return String(b).localeCompare(String(a));
}

function raidAutocompleteChoices(entries, commandName, focusedValue = '', language = 'tr') {
    const focused = String(focusedValue || '').trim().toLocaleLowerCase('tr-TR');
    const manualAdd = commandName === 'raid-oyuncu-ekle';

    return [...entries]
        .map(([messageId, raid]) => [String(messageId), raid])
        .filter(([, raid]) => !manualAdd || (raid.published !== false && !isRaidClosed(raid)))
        .sort(([firstId, firstRaid], [secondId, secondRaid]) => {
            const firstClosed = isRaidClosed(firstRaid);
            const secondClosed = isRaidClosed(secondRaid);
            if (firstClosed !== secondClosed) return firstClosed ? 1 : -1;
            return raidMessageIdDesc(firstId, secondId);
        })
        .map(([messageId, raid]) => {
            const date = raid.gun && raid.ay !== undefined && raid.saat ? `${raid.gun}/${Number(raid.ay) + 1} ${raid.saat}` : t(language, 'raid.autocomplete.no_date');
            const closed = isRaidClosed(raid) ? t(language, 'raid.status.closed') : `${mainCount(raid)}/${raid.capacity}`;
            const label = `${messageId} | ${date} | ${raid.zindanKodu || raid.zindan} | ${closed}`;
            return { name: label.substring(0, 100), value: messageId, searchText: label.toLocaleLowerCase('tr-TR') };
        })
        .filter(choice => !focused || choice.searchText.includes(focused))
        .slice(0, 25)
        .map(({ name, value }) => ({ name, value }));
}

function getRaid(messageId) {
    return raidHafizasi.get(String(messageId)) || null;
}

function getRecentRaids({ guildId = null, limit = 10, includeClosed = false } = {}) {
    return [...raidHafizasi.entries()]
        .filter(([, raid]) => raid.published !== false && (!guildId || String(raid.guildId) === String(guildId)) && (includeClosed || !isRaidClosed(raid)))
        .sort(([firstId], [secondId]) => raidMessageIdDesc(firstId, secondId))
        .slice(0, Math.max(1, Math.min(25, Number(limit) || 10)))
        .map(([id, raid]) => ({ id, raid }));
}

function getAllRaids() {
    return [...raidHafizasi.entries()].map(([id, raid]) => ({ id, raid }));
}

function buildRaidMessagePayload(raid) {
    const language = raidLanguage(raid);
    const closed = isRaidClosed(raid);
    return {
        embeds: [raidEmbedOlustur(raid, language)],
        components: [raidButtonRow(closed, language)]
    };
}

function newRaidRecord(interaction, data, englishOnly = false) {
    return normalizeRaid({
        ...data, capacity: capacityForType(data.contentType),
        tarih: discordTarihMetniOlustur(data.unixZamani),
        channelId: interaction.channelId, guildId: interaction.guildId,
        creatorId: interaction.user.id, creatorMention: '<@' + interaction.user.id + '>',
        displayLanguage: englishOnly ? 'en' : interactionLanguage(interaction), ...(englishOnly ? { englishOnly: true } : {}),
        tanklar: [], healerlar: [], dpsler: [], yedekler: [],
        siradakiSira: 1, planOverrides: {}, planNeedsRefresh: true
    });
}

const publicationWorker = createPublicationWorker({
    entries: () => [...raidHafizasi.entries()], save: saveRaid, buildPayload: buildRaidMessagePayload,
    send: (channel, payload, client) => sendEmojiSafe(channel, 'send', payload, { client, channel }),
    commit: (id, raid, messageId, publishedAt) => {
        const updated = { ...raid, published: true, publishedAt, messageId, status: 'published' };
        delete updated.publicationAttempt; delete updated.retryAt;
        raidHafizasi.delete(id);
        raidHafizasi.set(messageId, updated);
        try { saveAllRaids(); }
        catch (error) { raidHafizasi.delete(messageId); raidHafizasi.set(id, raid); throw error; }
    }
});
const shareSchedule = createShareSchedule({ getRaids: getAllRaids });

async function raidManuelOyuncuEkle(interaction) {
    await interaction.deferReply({ flags: [64] });
    const language = interactionLanguage(interaction);
    const messageId = interaction.options.getString('id');
    const requestedRole = interaction.options.getString('role');
    const user = interaction.options.getUser('member');
    const member = interaction.options.getMember('member');
    const className = interaction.options.getString('klas').trim();
    const raid = raidHafizasi.get(String(messageId));
    if (!raid) return interaction.editReply(t(language, 'raid.manual.not_found'));
    if (raid.published === false || isRaidClosed(raid)) return interaction.editReply(t(language, 'raid.manual.closed'));
    const penalty = raidPenaltyStatus(user.id, messageId, true);
    if (penalty.blocked) return interaction.editReply(t(language, 'raid.manual.blocked', { user, reason: penaltyMessage(penalty, language) }));

    const profile = getProfile(user.id, className);
    const inventory = manualPlayerInventory(raid, user.id, className, profile);
    const displayName = member?.displayName || user.globalName || user.username;
    const result = registerParticipant(raid, user, displayName, requestedRole, className, inventory);
    saveRaid(messageId, raid);
    const raidMessage = await updateRaidCard(interaction.client, messageId, raid, interaction.channelId);

    const notification = await sendManualRaidAddNotification(interaction.client, messageId, raid, user, result, raidMessage);
    let reply = result.overflow
        ? t(language, result.dpsLimitReached ? 'raid.manual.dps_overflow' : 'raid.manual.overflow', { capacity: result.dpsLimitReached ? dpsLimitForRaid(raid) : raid.capacity, user })
        : t(language, 'raid.manual.success', { user });
    if (!inventory.artifacts.length || !inventory.mounts.length || !inventory.companions.length) {
        reply += '\n' + t(language, 'raid.manual.missing_inventory');
    }
    return interaction.editReply(notification === 'failed'
        ? `${reply}\nOyuncu raid'e başarıyla eklendi ancak özel mesaj gönderilemedi.\n*The player was added successfully, but the direct message could not be delivered.*`
        : reply);
}

async function raidDuzenleKomutuYonet(interaction) {
    await interaction.deferReply({ flags: [64] });
    const language = interactionLanguage(interaction);
    const messageId = interaction.options.getString('id');
    let raid = raidHafizasi.get(String(messageId));
    if (!raid) return interaction.editReply(t(language, 'raid.manual.not_found'));
    if (raid.guildId && String(raid.guildId) !== String(interaction.guildId)) return interaction.editReply(t(language, 'common.no_permission'));
    if (!leaderOwnsRaid(interaction, raid) && !interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return interaction.editReply(t(language, 'common.no_permission'));

    if (raid.published === false && (publicationWorker.isBusy(String(messageId)) || raid.publicationAttempt)) return interaction.editReply('Publication is being reconciled. Please try again in a minute.');
    if (interaction.options.getBoolean?.('cancel-scheduled')) {
        if (raid.published !== false) return interaction.editReply('Delete the published registration message to remove this raid.');
        try { raidMesajiSilindi(messageId); }
        catch (error) { console.error('Scheduled raid cancellation failed:', error.message); return interaction.editReply('Failed to cancel scheduled raid. Please try again.'); }
        return interaction.editReply('Scheduled raid cancelled.');
    }
    if (raid.published === false) raid = deepClone(raid);
    const newDay = interaction.options.getInteger('gun');
    const newMonth = interaction.options.getInteger('ay');
    const newTime = interaction.options.getString('saat');
    const newDescription = interaction.options.getString('aciklama');
    const newYear = interaction.options.getInteger('yil');
    const newZone = interaction.options.getString('saat-dilimi');
    const fold = interaction.options.getString('tekrar-saati');
    const dateChanges = newDay !== null || newMonth !== null || newTime !== null || newYear !== null || newZone !== null || fold !== null;
    if (!dateChanges && newDescription === null) return interaction.editReply(t(language, 'raid.edit.no_fields'));
    if (dateChanges) {
        let snapshot;
        try {
            snapshot = resolveRaidTimeEdit(raid, { day: newDay, month: newMonth, time: newTime, year: newYear, zone: newZone, fold });
        } catch (error) {
            const explanations = {
                unknownZone: 'Eski raidin saat dilimi bilinmiyor; saat-dilimi alanını belirtin. / The legacy raid has no known time zone; specify time-zone.',
                gap: 'Bu yerel saat mevcut değil. / This local time does not exist.',
                fold: 'Bu saat iki kez yaşanıyor; tekrar-saati seçin. / This time occurs twice; choose repeated-time.',
                past: 'Başlangıç gelecekte olmalı. / Start time must be in the future.'
            };
            return interaction.editReply(explanations[error.message] || 'Tarih, saat veya IANA saat dilimi geçersiz. / Invalid date, time or IANA time zone.');
        }
        Object.assign(raid, snapshot);
        raid.tarih = discordTarihMetniOlustur(raid.unixZamani);
        raid.kapandi = false;
        raid.draftSent = false;
        raid.finalSent = false;
        raid.fiveMinuteCheckpointSent = false;
        raid.kickoffFinalSent = false;
        raid.finalMessageId = null;
        raid.finalPlanFingerprint = null;
        raid.planApproved = false;
        raid.planNeedsRefresh = true;
        raid.attendancePromptSent = false;
        raid.attendanceCompleted = false;
        raid.attendanceRoster = [];
        raid.attendanceDraftAbsentIds = [];
        raid.attendanceResult = null;
    }
    if (newDescription !== null) raid.aciklama = newDescription.trim();
    if (raid.published === false && dateChanges) { raid.publishAt = publicationTime(raid); delete raid.retryAt; }
    try { saveRaid(messageId, raid); }
    catch (error) { console.error('Raid edit could not be saved:', error.message); return interaction.editReply(t(language, 'common.error')); }
    if (raid.published !== false) await updateRaidCard(interaction.client, messageId, raid, interaction.channelId);
    return interaction.editReply(t(language, 'raid.edit.success', { raidName: raid.zindan }));
}

const raidCreation = createRaidCreation({
    contents: zindanListesi,
    preferences: createTimePreferences(),
    canManage,
    schedule: async (interaction, data, session) => {
        const id = session.token;
        let raid = [...raidHafizasi.values()].find(record => record.raidId === id);
        if (!raid) {
            raid = { ...newRaidRecord(interaction, data, true), raidId: id, status: 'scheduled', published: false,
                publishAt: publicationTime(data), createdAt: Math.floor(Date.now() / 1000) };
            try { saveRaid(id, raid); }
            catch (error) { raidHafizasi.delete(id); throw error; }
        }
        // Confirm persistence first. Immediate publication uses the same worker;
        // Discord/network delays must not consume the interaction token lifetime.
        if (raid.publishAt <= Date.now() / 1000) setImmediate(() => publicationWorker.publish(interaction.client, id).catch(console.error));
        return scheduledConfirmation(raid);
    },
    publish: async (interaction, data, session) => {
        const raid = newRaidRecord(interaction, data);
        // Retain a sent message if persistence fails, so retry saves it instead
        // of publishing another raid. Discord also deduplicates the nonce.
        if (!session.publishedMessage) session.publishedMessage = await sendEmojiSafe(interaction.channel, 'send', {
            embeds: [raidEmbedOlustur(raid)], components: [raidButtonRow()],
            nonce: session.token, enforceNonce: true
        }, interaction);
        saveRaid(session.publishedMessage.id, raid);
    }
});

async function handleRaidCreation(interaction) {
    return raidCreation.handle(interaction);
}

async function handleRegistration(interaction) {
    if (interaction.isStringSelectMenu() && interaction.customId === 'raid_language') {
        const selected = interaction.values[0];
        const language = selected === 'tr' || selected === 'en'
            ? selected
            : interactionLanguage(interaction);
        const messageId = interaction.message.id;
        const raid = raidHafizasi.get(String(messageId));
        if (!raid) return privateReply(interaction, { content: t(language, 'raid.manual.not_found') });
        const label = selected === 'auto' ? t(language, 'language.auto_name') : selected === 'tr' ? 'Türkçe' : 'English';
        return privateReply(interaction, {
            content: t(language, 'language.saved', { language: label }),
            embeds: [raidEmbedOlustur(raid, language)]
        });
    }

    if (interaction.isButton() && (interaction.customId.startsWith('raid_join_') || interaction.customId.startsWith('raid_bas_'))) {
        const language = interactionLanguage(interaction);
        const role = interaction.customId.split('_')[2];
        const messageId = interaction.message.id;
        const raid = raidHafizasi.get(String(messageId));
        if (!raid || isRaidClosed(raid)) return privateReply(interaction, { content: t(language, 'raid.registration.closed') });
        const penalty = raidPenaltyStatus(interaction.user.id, messageId, true);
        if (penalty.blocked) return privateReply(interaction, { content: penaltyMessage(penalty, language) });
        const menu = new StringSelectMenuBuilder()
            .setCustomId(`raid_class_${role}_${messageId}`)
            .setPlaceholder(t(language, 'raid.registration.class_placeholder'))
            .addOptions(klasSecenekleri[role]);
        return privateReply(interaction, {
            content: t(language, 'raid.registration.choose_class', { role: roleLabel(language, role) }),
            components: [new ActionRowBuilder().addComponents(menu)]
        });
    }

    if (interaction.isStringSelectMenu() && (interaction.customId.startsWith('raid_class_') || interaction.customId.startsWith('raid_klas_secim_'))) {
        const language = interactionLanguage(interaction);
        const parts = interaction.customId.split('_');
        const legacyMenu = interaction.customId.startsWith('raid_klas_secim_');
        const role = parts[legacyMenu ? 3 : 2];
        const messageId = parts[legacyMenu ? 4 : 3];
        const raid = raidHafizasi.get(String(messageId));
        if (!raid || isRaidClosed(raid)) return interaction.update({ content: t(language, 'raid.registration.closed'), components: [] });
        const className = interaction.values[0];
        const profile = getProfile(interaction.user.id, className);
        const session = {
            messageId,
            role,
            className,
            displayName: displayNameFromInteraction(interaction, interaction.user),
            inventory: profile ? normalizeInventory(profile.inventory) : normalizeInventory(),
            language
        };
        if (profile && profileRefreshRequested(interaction.user.id)) return completeRegistration(interaction, session, true);
        if (profile) session.forceProfileRefresh = true;
        return startProfileSelection(interaction, session, true);
    }

    if (interaction.isButton() && interaction.customId.startsWith('raid_profile_update_')) {
        const language = interactionLanguage(interaction);
        const parts = interaction.customId.split('_');
        const role = parts[3];
        const messageId = parts[4];
        const raid = raidHafizasi.get(String(messageId));
        if (!raid || isRaidClosed(raid)) return privateReply(interaction, { content: t(language, 'raid.registration.closed') });
        const participant = findParticipant(raid, interaction.user.id);
        if (!participant) return privateReply(interaction, { content: t(language, 'raid.registration.profile_missing') });
        return startProfileSelection(interaction, {
            messageId,
            role: participant.intendedRole || role,
            className: participant.klas,
            displayName: participant.displayName,
            inventory: normalizeInventory(participant.inventory),
            preservePlacement: true,
            language
        }, false);
    }

    if (interaction.isButton() && interaction.customId === 'raid_profile_cancel') {
        const language = interactionLanguage(interaction);
        profilSecimHafizasi.delete(interaction.user.id);
        return interaction.update({ content: t(language, 'raid.registration.profile_cancelled'), components: [] });
    }

    if (interaction.isButton() && interaction.customId === 'raid_profile_confirm') {
        const session = profilSecimHafizasi.get(interaction.user.id);
        if (!session) return interaction.update({ content: t(interactionLanguage(interaction), 'raid.registration.profile_expired'), components: [] });
        return completeRegistration(interaction, session, false);
    }

    if (interaction.isButton() && interaction.customId === 'raid_profile_review_back') {
        const session = profilSecimHafizasi.get(interaction.user.id);
        if (!session) return interaction.update({ content: t(interactionLanguage(interaction), 'raid.registration.profile_expired'), components: [] });
        const flow = profileFlow(session);
        return interaction.update(profileStepPayload(session, flow[flow.length - 1]));
    }

    if (interaction.isButton() && interaction.customId.startsWith('raid_profile_back_')) {
        const session = profilSecimHafizasi.get(interaction.user.id);
        if (!session) return interaction.update({ content: t(interactionLanguage(interaction), 'raid.registration.profile_expired'), components: [] });
        const currentCategory = interaction.customId.replace('raid_profile_back_', '');
        const flow = profileFlow(session);
        const currentIndex = flow.indexOf(currentCategory);
        const previousCategory = currentIndex > 0 ? flow[currentIndex - 1] : flow[0];
        return interaction.update(profileStepPayload(session, previousCategory));
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('raid_profile_')) {
        const session = profilSecimHafizasi.get(interaction.user.id);
        if (!session) return interaction.update({ content: t(interactionLanguage(interaction), 'raid.registration.profile_expired'), components: [] });
        const category = interaction.customId.replace('raid_profile_', '');
        if (!['artifacts', 'mounts', 'companions', 'auras'].includes(category)) return null;
        session.inventory[category] = mergeRoleFilteredSelection(session, category, selectionValues(interaction));
        profilSecimHafizasi.set(interaction.user.id, session);

        const flow = profileFlow(session);
        const currentIndex = flow.indexOf(category);
        if (currentIndex >= 0 && currentIndex < flow.length - 1) {
            return interaction.update(profileStepPayload(session, flow[currentIndex + 1]));
        }
        return interaction.update(profileReviewPayload(session));
    }

    if (interaction.isButton() && (interaction.customId === 'raid_leave' || interaction.customId === 'raid_cikis')) {
        await interaction.deferReply({ flags: [64] });
        const language = interactionLanguage(interaction);
        const messageId = interaction.message.id;
        const raid = raidHafizasi.get(String(messageId));
        if (!raid) return interaction.editReply(t(language, 'raid.manual.not_found'));
        const removed = findAndRemoveParticipant(raid, interaction.user.id);
        if (!removed) return interaction.editReply(t(language, 'raid.leave.not_joined'));
        markPlanDirty(raid);
        saveRaid(messageId, raid);
        await updateRaidCard(interaction.client, messageId, raid, interaction.channelId);

        if (removed.role !== 'yedek') {
            const approval = await requestReserveApproval(interaction.client, messageId, raid, removed.role);
            if (approval.candidate) {
                return interaction.editReply(t(language, approval.approvalSent
                    ? 'raid.leave.approval_sent' : 'raid.leave.approval_failed', { player: approval.candidate.mention }));
            }
        }
        return interaction.editReply(t(language, 'raid.leave.success'));
    }
    return null;
}

async function handleReserveApproval(interaction) {
    if (interaction.isButton() && interaction.customId.startsWith('raid_reserve_')) {
        const language = interactionLanguage(interaction);
        const parts = interaction.customId.split('_');
        const action = parts[2];
        const messageId = parts[3];
        const raid = raidHafizasi.get(String(messageId));
        if (!raid || !leaderOwnsRaid(interaction, raid)) return privateReply(interaction, { content: t(language, 'raid.reserve.leader_only') });

        if (action === 'accept') {
            await interaction.deferUpdate();
            const candidate = await promoteReserve(interaction.client, messageId);
            return interaction.editReply({ content: candidate ? t(language, 'raid.reserve.promoted', { player: candidate.mention }) : t(language, 'raid.reserve.not_found'), components: [] });
        }
        if (action === 'empty') {
            raid.pendingReserve = null;
            saveRaid(messageId, raid);
            return interaction.update({ content: t(language, 'raid.reserve.left_empty'), components: [] });
        }
        if (action === 'other') {
            if (!raid.yedekler.length) return interaction.update({ content: t(language, 'raid.reserve.not_found'), components: [] });
            const options = raid.yedekler.slice(0, 25).map(player => ({
                label: String(player.displayName || player.klas).substring(0, 100),
                value: String(player.userId),
                description: `${player.intendedRole === 'heal' ? 'HEALER' : String(player.intendedRole).toUpperCase()} • ${player.klas}`.substring(0, 100)
            }));
            const menu = new StringSelectMenuBuilder().setCustomId(`raid_reserve_choose_${messageId}`).setPlaceholder(t(language, 'raid.reserve.choose_placeholder')).addOptions(options);
            return interaction.update({ content: t(language, 'raid.reserve.choose_prompt'), components: [new ActionRowBuilder().addComponents(menu)] });
        }
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('raid_reserve_choose_')) {
        const language = interactionLanguage(interaction);
        const messageId = interaction.customId.split('_')[3];
        const raid = raidHafizasi.get(String(messageId));
        if (!raid || !leaderOwnsRaid(interaction, raid)) return privateReply(interaction, { content: t(language, 'common.no_permission') });
        await interaction.deferUpdate();
        const candidate = await promoteReserve(interaction.client, messageId, interaction.values[0]);
        return interaction.editReply({ content: candidate ? t(language, 'raid.reserve.promoted', { player: candidate.mention }) : t(language, 'raid.reserve.not_found'), components: [] });
    }
    return null;
}

async function handleAttendanceInteraction(interaction) {
    const isAttendanceSelect = interaction.isStringSelectMenu() && interaction.customId.startsWith('raid_attendance_absent_');
    const isAttendanceButton = interaction.isButton() && interaction.customId.startsWith('raid_attendance_');
    if (!isAttendanceSelect && !isAttendanceButton) return null;
    const language = interactionLanguage(interaction);

    const parts = interaction.customId.split('_');
    const action = parts[2];
    const messageId = parts[3];
    const raid = raidHafizasi.get(String(messageId));
    if (!raid || !leaderOwnsRaid(interaction, raid)) {
        return privateReply(interaction, { content: t(language, 'raid.attendance.leader_only') });
    }
    const roster = Array.isArray(raid.attendanceRoster) && raid.attendanceRoster.length
        ? raid.attendanceRoster
        : attendanceRosterSnapshot(raid);
    if (attendanceInProgress.has(messageId)) return privateReply(interaction, { content: attendanceLines('busy') });
    if (raid.attendanceCompleted) {
        return interaction.update({ content: '', embeds: [buildAttendanceEmbed(interaction.client, raid, roster)], components: [] });
    }
    const page = Number(parts[4] || 0);
    if (['absent', 'page'].includes(action) && (!Number.isInteger(page) || page < 0 || page >= Math.ceil(roster.length / 25))) return null;

    if (isAttendanceSelect && action === 'absent') {
        const visibleIds = new Set(roster.slice(page * 25, (page + 1) * 25).map(player => String(player.userId)));
        const selectedIds = interaction.values.map(String).filter(id => visibleIds.has(id));
        raid.attendanceDraftAbsentIds = [...new Set([
            ...(raid.attendanceDraftAbsentIds || []).filter(id => !visibleIds.has(id)), ...selectedIds
        ])];
        saveRaid(messageId, raid);
        return interaction.update({
            content: '', embeds: [buildAttendanceEmbed(interaction.client, raid, roster, { selected: true, page })],
            components: roster.length > 25
                ? attendancePromptComponents(messageId, roster, language, page, raid.attendanceDraftAbsentIds)
                : [attendanceConfirmRow(messageId, language)]
        });
    }

    if (action === 'page') return interaction.update({
        content: '', embeds: [buildAttendanceEmbed(interaction.client, raid, roster, { selected: Boolean(raid.attendanceDraftAbsentIds?.length), page })],
        components: attendancePromptComponents(messageId, roster, language, page, raid.attendanceDraftAbsentIds || [])
    });

    if (action === 'reset') {
        raid.attendanceDraftAbsentIds = [];
        saveRaid(messageId, raid);
        return interaction.update({
            content: '', embeds: [buildAttendanceEmbed(interaction.client, raid, roster)],
            components: attendancePromptComponents(messageId, roster, language)
        });
    }

    if (action === 'all' || action === 'confirm') {
        attendanceInProgress.add(messageId);
        try {
            // Acknowledge before waiting for player DMs; the existing finalizer owns all counters and persistence.
            await interaction.deferUpdate();
            await finalizeAttendance(interaction.client, messageId, raid, action === 'all' ? [] : raid.attendanceDraftAbsentIds || []);
            return await interaction.editReply({ content: '', embeds: [buildAttendanceEmbed(interaction.client, raid, roster)], components: [] });
        } finally { attendanceInProgress.delete(messageId); }
    }

    return null;
}

async function handlePlanInteraction(interaction) {
    const reviewHandled = await leaderReview.handle(interaction);
    if (reviewHandled !== null) return reviewHandled;

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('raid_plan_player_')) {
        const language = interactionLanguage(interaction);
        const messageId = interaction.customId.split('_')[3];
        const raid = raidHafizasi.get(String(messageId));
        if (!raid || !leaderOwnsRaid(interaction, raid)) return privateReply(interaction, { content: t(language, 'common.no_permission') });
        const userId = interaction.values[0];
        return interaction.update({
            content: t(language, 'raid.plan.choose_field'),
            components: [new ActionRowBuilder().addComponents(planCategoryMenu(messageId, userId, language))]
        });
    }

    if (interaction.isStringSelectMenu() && interaction.customId.startsWith('raid_plan_category_')) {
        const language = interactionLanguage(interaction);
        const parts = interaction.customId.split('_');
        const messageId = parts[3];
        const userId = parts[4];
        const raid = raidHafizasi.get(String(messageId));
        if (!raid || !leaderOwnsRaid(interaction, raid)) return privateReply(interaction, { content: t(language, 'common.no_permission') });
        const player = findParticipant(raid, userId);
        if (!player) return interaction.update({ content: t(language, 'raid.plan.player_not_found'), components: [] });
        const category = interaction.values[0];
        return interaction.update({
            content: t(language, 'raid.plan.new_value', { player: player.displayName }),
            components: [new ActionRowBuilder().addComponents(planValueMenu(messageId, player, category, language))]
        });
    }

    return null;
}

async function raidSisteminiYonet(interaction) {
    interaction = emojiSafeInteraction(interaction);
    try {
        const shareHandled = await shareSchedule.handle(interaction);
        if (shareHandled !== null) return shareHandled;
        const creationHandled = await handleRaidCreation(interaction);
        if (creationHandled !== null) return creationHandled;
        const registrationHandled = await handleRegistration(interaction);
        if (registrationHandled !== null) return registrationHandled;
        const reserveHandled = await handleReserveApproval(interaction);
        if (reserveHandled !== null) return reserveHandled;
        const attendanceHandled = await handleAttendanceInteraction(interaction);
        if (attendanceHandled !== null) return attendanceHandled;
        return await handlePlanInteraction(interaction);
    } catch (error) {
        console.error('Raid sisteminde hata oluştu:', error);
        const englishSchedule = ['schedule', 'share-schedule'].includes(interaction.commandName) || /^raid_(schedule|share)_/.test(interaction.customId || '');
        const payload = { content: englishSchedule ? 'The operation failed. Please try again.' : t(interactionLanguage(interaction), 'common.error'), components: [] };
        if (interaction.deferred || interaction.replied) return interaction.editReply(payload).catch(replyError => console.error('Raid error reply failed:', replyError));
        return privateReply(interaction, payload).catch(replyError => console.error('Raid error reply failed:', replyError));
    }
}

loadRaids();
loadProfiles();
loadAttendance();

module.exports = {
    scheduleCommand, shareScheduleCommand,
    raidKomutu,
    raidOyuncuEkleKomutu,
    raidDuzenleKomutu,
    raidSisteminiYonet,
    raidAutocompleteYonet,
    raidManuelOyuncuEkle,
    raidDuzenleKomutuYonet,
    raidZamanlayicisiniBaslat,
    raidMesajiSilindi,
    raidMesajKayitlariniSil,
    getRaid,
    getRecentRaids,
    getAllRaids,
    buildRaidMessagePayload,
    _test: {
        buildAttendanceEmbed,
        attendancePromptComponents,
        attendanceConfirmRow,
        buildAbsenceWarningEmbed,
        sendAbsenceWarning,
        buildRaidNotificationEmbed,
        manualRaidLinkRow,
        buildManualRaidAddEmbed,
        sendManualRaidAddNotification,
        normalizeRaid,
        profileClassKey,
        findSavedProfile,
        manualPlayerInventory,
        registerParticipant,
        isRaidClosed,
        contentTypeFromValue,
        capacityForType,
        dpsLimitForRaid,
        hasRaidRoleSpace,
        rosterFingerprint,
        planInputFingerprint,
        planPublicationAction,
        raidAutocompleteChoices,
        kayipDiscordKaynagiHatasi,
        generatePlan,
        raidLanguage,
        raidEmbedOlustur,
        raidButtonRow,
        raidLanguageRow,
        inventoryMenu,
        dateComponents,
        klasSecenekleri,
        profileStepPayload,
        profileReviewPayload,
        normalizeAttendanceRecord,
        raidPenaltyStatus,
        absenceApplied,
        attendanceRosterSnapshot
    }
};
