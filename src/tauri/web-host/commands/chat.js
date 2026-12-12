// @ts-check
import { characterAvatarFileNameFromStem } from '../../main/services/characters/character-identity.js';

/** Read ST's records-or-missing response once for both reads and commits. @param {ReturnType<import('../backend.js').createBackend>} backend @param {any} address */
export function readChatRecords({ json }, address) {
    const payload = json('/api/chats/get', address);
    if (Array.isArray(payload)) return payload;
    if (payload !== null && typeof payload === 'object' && Object.keys(payload).length === 0) return null;
    throw new Error(`Invalid chat payload for ${address.avatar_url}/${address.file_name}: expected records or {}`);
}

/** @param {ReturnType<import('../backend.js').createBackend>} backend @param {ReturnType<import('../protocols/resources.js').createResources>} resources @returns {import('../install.js').CommandHandlers} */
export function createChatCommands(backend, resources) {
    return {
        get_chat_payload_path: ({ characterName, fileName, allowNotFound }) => {
            const payload = readChatRecords(backend, { avatar_url: characterAvatarFileNameFromStem(characterName), file_name: fileName });
            if (payload !== null) {
                return resources.path(new TextEncoder().encode(payload.map(record => JSON.stringify(record)).join('\n')));
            }
            if (allowNotFound) return '';
            throw { NotFound: `Chat not found: ${characterName}/${fileName}` };
        },
        find_last_character_chat_message: ({ characterName, fileName, query = {} }) => {
            const { scanLimit = 2000, ...filters } = query;
            if (Object.keys(filters).length) {
                throw { Unsupported: `Web Host does not support last-message filters: ${Object.keys(filters).join(', ')}` };
            }
            if (!(scanLimit > 0)) throw { InvalidData: 'scanLimit must be greater than 0' };
            const records = readChatRecords(backend, { avatar_url: characterAvatarFileNameFromStem(characterName), file_name: fileName });
            if (records === null) throw { NotFound: `Chat not found: ${characterName}/${fileName}` };
            // The first record is the chat header; message indexes count from the record after it.
            const messageCount = records.length - 1;
            return messageCount > 0 ? { index: messageCount - 1, message: records[messageCount] } : null;
        },
    };
}
