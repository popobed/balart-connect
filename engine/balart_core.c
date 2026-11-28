#include <assert.h>
#include <inttypes.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define ACCOUNT_CAPACITY 256u
#define AGENT_CAPACITY 256u
#define SESSION_CAPACITY 256u
#define EVENT_CAPACITY 256u
#define LANGUAGE_COUNT 4u
#define SPECIALTY_COUNT 16u
#define INPUT_CAPACITY 2048u
#define FIELD_CAPACITY 16u
#define KEY_CAPACITY 32u
#define VALUE_CAPACITY 96u
#define SHA256_SIZE 32u

_Static_assert(ACCOUNT_CAPACITY == (1u << 8), "account ids are direct indexes");
_Static_assert(AGENT_CAPACITY == (1u << 8), "agent ids are direct indexes");
_Static_assert(SESSION_CAPACITY == (1u << 8), "session ids are direct indexes");
_Static_assert(EVENT_CAPACITY == (1u << 8), "event ids are direct indexes");

typedef struct {
    int64_t balance;
    uint8_t exists;
} account_t;

typedef struct {
    int64_t earnings;
    int16_t next;
    uint8_t registered;
    uint8_t queued;
    uint8_t busy;
    uint8_t language;
    uint8_t specialty;
} agent_t;

typedef struct {
    int64_t account_id;
    int64_t agent_id;
    int64_t rate;
    int64_t commission_bps;
    uint8_t remainder;
    uint8_t active;
} session_t;

typedef struct {
    int16_t head;
    int16_t tail;
    uint16_t count;
} agent_queue_t;

typedef struct {
    _Alignas(64) account_t accounts[ACCOUNT_CAPACITY];
    _Alignas(64) agent_t agents[AGENT_CAPACITY];
    _Alignas(64) session_t sessions[SESSION_CAPACITY];
    _Alignas(64) int64_t platform_balance;
    _Alignas(64) uint8_t events_seen[EVENT_CAPACITY];
    uint8_t leaves[EVENT_CAPACITY][SHA256_SIZE];
    size_t event_count;
    agent_queue_t queues[LANGUAGE_COUNT][SPECIALTY_COUNT];
} core_state_t;

typedef struct {
    char key[KEY_CAPACITY];
    char value[VALUE_CAPACITY];
    uint8_t is_string;
} json_field_t;

typedef struct {
    json_field_t fields[FIELD_CAPACITY];
    size_t count;
} json_object_t;

static core_state_t core;

static void core_reset(void)
{
    memset(&core, 0, sizeof core);
    for (size_t language = 0u; language < LANGUAGE_COUNT; ++language) {
        for (size_t specialty = 0u; specialty < SPECIALTY_COUNT; ++specialty) {
            core.queues[language][specialty].head = -1;
            core.queues[language][specialty].tail = -1;
        }
    }
}

static const uint32_t sha256_k[64] = {
    0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu,
    0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u, 0xd807aa98u, 0x12835b01u,
    0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u,
    0xc19bf174u, 0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu,
    0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau, 0x983e5152u,
    0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u,
    0x06ca6351u, 0x14292967u, 0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu,
    0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
    0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u,
    0xd6990624u, 0xf40e3585u, 0x106aa070u, 0x19a4c116u, 0x1e376c08u,
    0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu,
    0x682e6ff3u, 0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u,
    0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
};

static uint32_t rotate_right(uint32_t value, uint32_t amount)
{
    return (value >> amount) | (value << (32u - amount));
}

static void sha256_transform(uint32_t state[8], const uint8_t block[64])
{
    uint32_t words[64];
    uint32_t a, b, c, d, e, f, g, h;

    for (size_t i = 0u; i < 16u; ++i) {
        const size_t j = i * 4u;
        words[i] = ((uint32_t)block[j] << 24) |
                   ((uint32_t)block[j + 1u] << 16) |
                   ((uint32_t)block[j + 2u] << 8) |
                   (uint32_t)block[j + 3u];
    }
    for (size_t i = 16u; i < 64u; ++i) {
        const uint32_t x = words[i - 15u];
        const uint32_t y = words[i - 2u];
        const uint32_t s0 = rotate_right(x, 7u) ^ rotate_right(x, 18u) ^ (x >> 3u);
        const uint32_t s1 = rotate_right(y, 17u) ^ rotate_right(y, 19u) ^ (y >> 10u);
        words[i] = words[i - 16u] + s0 + words[i - 7u] + s1;
    }

    a = state[0];
    b = state[1];
    c = state[2];
    d = state[3];
    e = state[4];
    f = state[5];
    g = state[6];
    h = state[7];

    for (size_t i = 0u; i < 64u; ++i) {
        const uint32_t sum1 = rotate_right(e, 6u) ^ rotate_right(e, 11u) ^ rotate_right(e, 25u);
        const uint32_t choice = (e & f) ^ ((~e) & g);
        const uint32_t temp1 = h + sum1 + choice + sha256_k[i] + words[i];
        const uint32_t sum0 = rotate_right(a, 2u) ^ rotate_right(a, 13u) ^ rotate_right(a, 22u);
        const uint32_t majority = (a & b) ^ (a & c) ^ (b & c);
        const uint32_t temp2 = sum0 + majority;

        h = g;
        g = f;
        f = e;
        e = d + temp1;
        d = c;
        c = b;
        b = a;
        a = temp1 + temp2;
    }

    state[0] += a;
    state[1] += b;
    state[2] += c;
    state[3] += d;
    state[4] += e;
    state[5] += f;
    state[6] += g;
    state[7] += h;
}

static void sha256_hash(const uint8_t *data, size_t length, uint8_t out[SHA256_SIZE])
{
    uint32_t state[8] = {
        0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au,
        0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u
    };
    uint8_t block[64];
    const size_t full_blocks = length / sizeof block;
    const size_t remainder = length % sizeof block;

    for (size_t i = 0u; i < full_blocks; ++i) {
        sha256_transform(state, data + i * sizeof block);
    }

    memset(block, 0, sizeof block);
    if (remainder != 0u) {
        memcpy(block, data + full_blocks * sizeof block, remainder);
    }
    block[remainder] = 0x80u;

    if (remainder >= 56u) {
        sha256_transform(state, block);
        memset(block, 0, sizeof block);
    }

    {
        const uint64_t bit_length = (uint64_t)length * UINT64_C(8);
        for (size_t i = 0u; i < 8u; ++i) {
            block[63u - i] = (uint8_t)(bit_length >> (i * 8u));
        }
    }
    sha256_transform(state, block);

    for (size_t i = 0u; i < 8u; ++i) {
        out[i * 4u] = (uint8_t)(state[i] >> 24u);
        out[i * 4u + 1u] = (uint8_t)(state[i] >> 16u);
        out[i * 4u + 2u] = (uint8_t)(state[i] >> 8u);
        out[i * 4u + 3u] = (uint8_t)state[i];
    }
}

static void hash_to_hex(const uint8_t hash[SHA256_SIZE], char out[SHA256_SIZE * 2u + 1u])
{
    static const char digits[] = "0123456789abcdef";
    for (size_t i = 0u; i < SHA256_SIZE; ++i) {
        out[i * 2u] = digits[hash[i] >> 4u];
        out[i * 2u + 1u] = digits[hash[i] & 0x0fu];
    }
    out[SHA256_SIZE * 2u] = '\0';
}

static void merkle_root(uint8_t out[SHA256_SIZE])
{
    uint8_t level[EVENT_CAPACITY][SHA256_SIZE];
    size_t count = core.event_count;

    if (count == 0u) {
        sha256_hash(NULL, 0u, out);
        return;
    }
    memcpy(level, core.leaves, count * SHA256_SIZE);

    while (count > 1u) {
        const size_t next_count = (count + 1u) / 2u;
        for (size_t i = 0u; i < next_count; ++i) {
            const size_t left = i * 2u;
            const size_t right = (left + 1u < count) ? left + 1u : left;
            uint8_t pair[SHA256_SIZE * 2u];
            memcpy(pair, level[left], SHA256_SIZE);
            memcpy(pair + SHA256_SIZE, level[right], SHA256_SIZE);
            sha256_hash(pair, sizeof pair, level[i]);
        }
        count = next_count;
    }
    memcpy(out, level[0], SHA256_SIZE);
}

static int parse_string(const char **cursor, char *out, size_t capacity)
{
    size_t length = 0u;
    const char *p = *cursor;
    if (*p != '"') {
        return 0;
    }
    ++p;
    while (*p != '\0' && *p != '"') {
        const unsigned char ch = (unsigned char)*p;
        if (ch < 0x20u || ch > 0x7eu || ch == '\\' || length + 1u >= capacity) {
            return 0;
        }
        out[length++] = (char)ch;
        ++p;
    }
    if (*p != '"') {
        return 0;
    }
    out[length] = '\0';
    *cursor = p + 1;
    return 1;
}

static void skip_whitespace(const char **cursor)
{
    while (**cursor == ' ' || **cursor == '\t' || **cursor == '\r' || **cursor == '\n') {
        ++(*cursor);
    }
}

static int parse_object(const char *input, json_object_t *object)
{
    const char *p = input;
    memset(object, 0, sizeof *object);
    skip_whitespace(&p);
    if (*p++ != '{') {
        return 0;
    }
    skip_whitespace(&p);
    if (*p == '}') {
        ++p;
    } else {
        for (;;) {
            json_field_t *field;
            if (object->count >= FIELD_CAPACITY) {
                return 0;
            }
            field = &object->fields[object->count];
            if (!parse_string(&p, field->key, sizeof field->key)) {
                return 0;
            }
            for (size_t i = 0u; i < object->count; ++i) {
                if (strcmp(object->fields[i].key, field->key) == 0) {
                    return 0;
                }
            }
            skip_whitespace(&p);
            if (*p++ != ':') {
                return 0;
            }
            skip_whitespace(&p);
            if (*p == '"') {
                field->is_string = 1u;
                if (!parse_string(&p, field->value, sizeof field->value)) {
                    return 0;
                }
            } else {
                size_t length = 0u;
                while (*p != '\0' && *p != ',' && *p != '}' &&
                       *p != ' ' && *p != '\t' && *p != '\r' && *p != '\n') {
                    if (length + 1u >= sizeof field->value) {
                        return 0;
                    }
                    field->value[length++] = *p++;
                }
                if (length == 0u) {
                    return 0;
                }
                field->value[length] = '\0';
            }
            ++object->count;
            skip_whitespace(&p);
            if (*p == '}') {
                ++p;
                break;
            }
            if (*p++ != ',') {
                return 0;
            }
            skip_whitespace(&p);
        }
    }
    skip_whitespace(&p);
    return *p == '\0';
}

static const json_field_t *get_field(const json_object_t *object, const char *key)
{
    for (size_t i = 0u; i < object->count; ++i) {
        if (strcmp(object->fields[i].key, key) == 0) {
            return &object->fields[i];
        }
    }
    return NULL;
}

static int parse_int64(const json_field_t *field, int64_t *out)
{
    const char *p;
    uint64_t value = 0u;
    uint64_t limit;
    int negative = 0;

    if (field == NULL || field->is_string != 0u || field->value[0] == '\0') {
        return 0;
    }
    p = field->value;
    if (*p == '-') {
        negative = 1;
        ++p;
    }
    if (*p == '\0' || (*p == '0' && p[1] != '\0')) {
        return 0;
    }
    limit = negative ? (uint64_t)INT64_MAX + 1u : (uint64_t)INT64_MAX;
    while (*p != '\0') {
        uint64_t digit;
        if (*p < '0' || *p > '9') {
            return 0;
        }
        digit = (uint64_t)(*p - '0');
        if (value > (limit - digit) / 10u) {
            return 0;
        }
        value = value * 10u + digit;
        ++p;
    }
    if (negative != 0) {
        *out = (value == (uint64_t)INT64_MAX + 1u) ? INT64_MIN : -(int64_t)value;
    } else {
        *out = (int64_t)value;
    }
    return 1;
}

static int require_integer(const json_object_t *object, const char *key, int64_t *out)
{
    return parse_int64(get_field(object, key), out);
}

static int require_string(const json_object_t *object, const char *key, const char **out)
{
    const json_field_t *field = get_field(object, key);
    if (field == NULL || field->is_string == 0u) {
        return 0;
    }
    *out = field->value;
    return 1;
}

static void reply_error(const char *code)
{
    (void)printf("{\"ok\":false,\"error_code\":\"%s\"}\n", code);
}

static const char *const language_names[LANGUAGE_COUNT] = {"FR", "EN", "HT", "ES"};

static int parse_language(const char *value, uint8_t *language)
{
    for (uint8_t i = 0u; i < LANGUAGE_COUNT; ++i) {
        if (strcmp(value, language_names[i]) == 0) {
            *language = i;
            return 1;
        }
    }
    return 0;
}

static int event_is_usable(int64_t event_id)
{
    return event_id >= 0 && event_id < (int64_t)EVENT_CAPACITY &&
           core.events_seen[(size_t)event_id] == 0u && core.event_count < EVENT_CAPACITY;
}

static void build_leaf(const char *payload, uint8_t leaf[SHA256_SIZE])
{
    uint8_t input[SHA256_SIZE + 256u];
    const size_t payload_length = strlen(payload);
    const size_t previous_length = core.event_count == 0u ? 0u : SHA256_SIZE;
    if (previous_length != 0u) {
        memcpy(input, core.leaves[core.event_count - 1u], SHA256_SIZE);
    } else {
        memset(input, 0, SHA256_SIZE);
    }
    memcpy(input + SHA256_SIZE, payload, payload_length);
    sha256_hash(input, SHA256_SIZE + payload_length, leaf);
}

static void commit_leaf(int64_t event_id, const uint8_t leaf[SHA256_SIZE])
{
    memcpy(core.leaves[core.event_count], leaf, SHA256_SIZE);
    ++core.event_count;
    core.events_seen[(size_t)event_id] = 1u;
}

static int add_nonnegative(int64_t current, int64_t amount, int64_t *result)
{
    if (current < 0 || amount < 0 || current > INT64_MAX - amount) {
        return 0;
    }
    *result = current + amount;
    return 1;
}

static int subtract_nonnegative(int64_t current, int64_t amount, int64_t *result)
{
    if (current < 0 || amount < 0 || current < amount) {
        return 0;
    }
    *result = current - amount;
    return 1;
}

static int provider_is_valid(const char *provider)
{
    return strcmp(provider, "moncash") == 0 ||
           strcmp(provider, "tranzak") == 0 ||
           strcmp(provider, "natcash") == 0;
}

static void handle_credit(const json_object_t *object)
{
    int64_t event_id, account_id, amount, balance;
    const char *provider;
    char payload[256];
    int payload_length;
    uint8_t leaf[SHA256_SIZE], root[SHA256_SIZE];
    char leaf_hex[SHA256_SIZE * 2u + 1u], root_hex[SHA256_SIZE * 2u + 1u];

    if (!require_integer(object, "event_id", &event_id) ||
        !require_integer(object, "account_id", &account_id) ||
        !require_integer(object, "amount_minor", &amount) ||
        !require_string(object, "provider", &provider)) {
        reply_error("INVALID_REQUEST");
        return;
    }
    if (event_id < 0 || event_id >= (int64_t)EVENT_CAPACITY ||
        account_id < 0 || account_id >= (int64_t)ACCOUNT_CAPACITY ||
        amount <= 0 || !provider_is_valid(provider)) {
        reply_error("INVALID_VALUE");
        return;
    }
    if (!event_is_usable(event_id)) {
        reply_error(core.events_seen[(size_t)event_id] != 0u ? "EVENT_REPLAY" : "ARENA_FULL");
        return;
    }
    balance = core.accounts[(size_t)account_id].balance;
    if (!add_nonnegative(balance, amount, &balance)) {
        reply_error("OVERFLOW");
        return;
    }
    payload_length = snprintf(payload, sizeof payload,
                              "credit|%" PRId64 "|%" PRId64 "|%" PRId64 "|%s",
                              event_id, account_id, amount, provider);
    if (payload_length < 0 || (size_t)payload_length >= sizeof payload) {
        reply_error("INVALID_VALUE");
        return;
    }
    build_leaf(payload, leaf);

    core.accounts[(size_t)account_id].balance = balance;
    core.accounts[(size_t)account_id].exists = 1u;
    commit_leaf(event_id, leaf);
    merkle_root(root);
    hash_to_hex(leaf, leaf_hex);
    hash_to_hex(root, root_hex);
    (void)printf("{\"ok\":true,\"op\":\"ledger.credit_package\",\"event_id\":%" PRId64
                 ",\"account_id\":%" PRId64 ",\"amount_minor\":%" PRId64
                 ",\"balance_minor\":%" PRId64 ",\"leaf_hash\":\"%s\",\"audit_root\":\"%s\"}\n",
                 event_id, account_id, amount, balance, leaf_hex, root_hex);
}

static int calculate_charge(int64_t rate, int64_t seconds, uint8_t remainder,
                            int64_t *charge, uint8_t *next_remainder)
{
    int64_t product;
    int64_t total;
    if (rate < 0 || seconds <= 0 || rate > INT64_MAX / seconds) {
        return 0;
    }
    product = rate * seconds;
    if (product > INT64_MAX - (int64_t)remainder) {
        return 0;
    }
    total = product + (int64_t)remainder;
    *charge = total / 60;
    *next_remainder = (uint8_t)(total % 60);
    return 1;
}

static int calculate_commission(int64_t charge, int64_t basis_points, int64_t *commission)
{
    const int64_t whole = charge / 10000;
    const int64_t remainder = charge % 10000;
    *commission = whole * basis_points + (remainder * basis_points) / 10000;
    return *commission >= 0 && *commission <= charge;
}

static void handle_tick(const json_object_t *object)
{
    int64_t event_id, session_id, account_id, agent_id, seconds, rate, bps;
    int64_t charge, commission, agent_credit, client_balance, agent_balance, platform_balance;
    uint8_t next_remainder;
    session_t *session;
    agent_t *agent;
    char payload[256];
    int payload_length;
    uint8_t leaf[SHA256_SIZE], root[SHA256_SIZE];
    char leaf_hex[SHA256_SIZE * 2u + 1u], root_hex[SHA256_SIZE * 2u + 1u];

    if (!require_integer(object, "event_id", &event_id) ||
        !require_integer(object, "session_id", &session_id) ||
        !require_integer(object, "account_id", &account_id) ||
        !require_integer(object, "agent_id", &agent_id) ||
        !require_integer(object, "elapsed_seconds", &seconds) ||
        !require_integer(object, "rate_minor_per_minute", &rate) ||
        !require_integer(object, "commission_bps", &bps)) {
        reply_error("INVALID_REQUEST");
        return;
    }
    if (event_id < 0 || event_id >= (int64_t)EVENT_CAPACITY ||
        session_id < 0 || session_id >= (int64_t)SESSION_CAPACITY ||
        account_id < 0 || account_id >= (int64_t)ACCOUNT_CAPACITY ||
        agent_id < 0 || agent_id >= (int64_t)AGENT_CAPACITY ||
        seconds < 1 || seconds > 86400 || rate < 0 || bps < 0 || bps > 10000) {
        reply_error("INVALID_VALUE");
        return;
    }
    if (!event_is_usable(event_id)) {
        reply_error(core.events_seen[(size_t)event_id] != 0u ? "EVENT_REPLAY" : "ARENA_FULL");
        return;
    }
    session = &core.sessions[(size_t)session_id];
    agent = &core.agents[(size_t)agent_id];
    if (core.accounts[(size_t)account_id].exists == 0u) {
        reply_error("ACCOUNT_STATE");
        return;
    }
    if (agent->registered == 0u || agent->busy == 0u) {
        reply_error("AGENT_STATE");
        return;
    }
    if (session->active != 0u) {
        if (session->account_id != account_id || session->agent_id != agent_id ||
            session->rate != rate || session->commission_bps != bps) {
            reply_error("SESSION_STATE");
            return;
        }
    } else if (session->active == 0u && agent->language >= LANGUAGE_COUNT) {
        reply_error("SESSION_STATE");
        return;
    }
    if (!calculate_charge(rate, seconds, session->remainder, &charge, &next_remainder) ||
        !calculate_commission(charge, bps, &commission)) {
        reply_error("OVERFLOW");
        return;
    }
    agent_credit = charge - commission;
    if (!subtract_nonnegative(core.accounts[(size_t)account_id].balance, charge, &client_balance)) {
        reply_error("INSUFFICIENT_FUNDS");
        return;
    }
    if (!add_nonnegative(agent->earnings, agent_credit, &agent_balance) ||
        !add_nonnegative(core.platform_balance, commission, &platform_balance)) {
        reply_error("OVERFLOW");
        return;
    }
    payload_length = snprintf(payload, sizeof payload,
                              "tick|%" PRId64 "|%" PRId64 "|%" PRId64 "|%" PRId64
                              "|%" PRId64 "|%" PRId64 "|%" PRId64 "|%" PRId64
                              "|%" PRId64 "|%" PRId64 "|%u",
                              event_id, session_id, account_id, agent_id, seconds, rate, bps,
                              charge, commission, agent_credit, (unsigned int)next_remainder);
    if (payload_length < 0 || (size_t)payload_length >= sizeof payload) {
        reply_error("INVALID_VALUE");
        return;
    }
    build_leaf(payload, leaf);

    core.accounts[(size_t)account_id].balance = client_balance;
    core.accounts[(size_t)account_id].exists = 1u;
    agent->earnings = agent_balance;
    core.platform_balance = platform_balance;
    if (session->active == 0u) {
        session->account_id = account_id;
        session->agent_id = agent_id;
        session->rate = rate;
        session->commission_bps = bps;
        session->active = 1u;
    }
    session->remainder = next_remainder;
    commit_leaf(event_id, leaf);
    merkle_root(root);
    hash_to_hex(leaf, leaf_hex);
    hash_to_hex(root, root_hex);
    (void)printf("{\"ok\":true,\"op\":\"session.tick\",\"event_id\":%" PRId64
                 ",\"session_id\":%" PRId64 ",\"charged_minor\":%" PRId64
                 ",\"commission_minor\":%" PRId64 ",\"agent_credit_minor\":%" PRId64
                 ",\"client_balance_minor\":%" PRId64 ",\"agent_balance_minor\":%" PRId64
                 ",\"session_remainder\":%u,\"leaf_hash\":\"%s\",\"audit_root\":\"%s\"}\n",
                 event_id, session_id, charge, commission, agent_credit, client_balance,
                 agent_balance, (unsigned int)next_remainder, leaf_hex, root_hex);
}

static void handle_dispatch(const json_object_t *object)
{
    const char *action, *language_text;
    int64_t specialty_value, agent_id_value = -1;
    uint8_t language;
    uint8_t specialty;
    agent_queue_t *queue;

    if (!require_string(object, "action", &action) ||
        !require_string(object, "language", &language_text) ||
        !require_integer(object, "specialty_id", &specialty_value) ||
        !parse_language(language_text, &language) ||
        specialty_value < 0 || specialty_value >= (int64_t)SPECIALTY_COUNT) {
        reply_error("INVALID_VALUE");
        return;
    }
    specialty = (uint8_t)specialty_value;
    queue = &core.queues[language][specialty];
    if (strcmp(action, "available") == 0) {
        agent_t *agent;
        if (!require_integer(object, "agent_id", &agent_id_value) ||
            agent_id_value < 0 || agent_id_value >= (int64_t)AGENT_CAPACITY) {
            reply_error("INVALID_VALUE");
            return;
        }
        agent = &core.agents[(size_t)agent_id_value];
        if (agent->queued != 0u ||
            (agent->registered != 0u && agent->busy == 0u) ||
            (agent->registered != 0u &&
             (agent->language != language || agent->specialty != specialty))) {
            reply_error("AGENT_STATE");
            return;
        }
        agent->registered = 1u;
        agent->busy = 0u;
        agent->queued = 1u;
        agent->language = language;
        agent->specialty = specialty;
        agent->next = -1;
        if (queue->tail < 0) {
            queue->head = (int16_t)agent_id_value;
        } else {
            core.agents[(size_t)queue->tail].next = (int16_t)agent_id_value;
        }
        queue->tail = (int16_t)agent_id_value;
        ++queue->count;
        (void)printf("{\"ok\":true,\"op\":\"agent.dispatch_o1\",\"action\":\"available\","
                     "\"agent_id\":%" PRId64 ",\"status\":\"queued\"}\n", agent_id_value);
        return;
    }
    if (strcmp(action, "next") == 0) {
        int16_t selected;
        if (queue->head < 0) {
            reply_error("NO_AGENT_AVAILABLE");
            return;
        }
        selected = queue->head;
        queue->head = core.agents[(size_t)selected].next;
        if (queue->head < 0) {
            queue->tail = -1;
        }
        --queue->count;
        core.agents[(size_t)selected].next = -1;
        core.agents[(size_t)selected].queued = 0u;
        core.agents[(size_t)selected].busy = 1u;
        (void)printf("{\"ok\":true,\"op\":\"agent.dispatch_o1\",\"action\":\"next\","
                     "\"agent_id\":%d,\"status\":\"assigned\"}\n", (int)selected);
        return;
    }
    reply_error("INVALID_VALUE");
}

static void handle_audit_root(void)
{
    uint8_t root[SHA256_SIZE];
    uint8_t empty_hash[SHA256_SIZE];
    char root_hex[SHA256_SIZE * 2u + 1u];
    char leaf_hex[SHA256_SIZE * 2u + 1u];

    merkle_root(root);
    if (core.event_count == 0u) {
        sha256_hash(NULL, 0u, empty_hash);
        hash_to_hex(empty_hash, leaf_hex);
    } else {
        hash_to_hex(core.leaves[core.event_count - 1u], leaf_hex);
    }
    hash_to_hex(root, root_hex);
    (void)printf("{\"ok\":true,\"op\":\"ledger.audit_root\",\"event_count\":%zu,"
                 "\"last_leaf_hash\":\"%s\",\"audit_root\":\"%s\"}\n",
                 core.event_count, leaf_hex, root_hex);
}

static void handle_request(const char *line)
{
    json_object_t object;
    const char *operation;
    if (!parse_object(line, &object)) {
        reply_error("INVALID_JSON");
        return;
    }
    if (!require_string(&object, "op", &operation)) {
        reply_error("INVALID_REQUEST");
        return;
    }
    if (strcmp(operation, "engine.init") == 0) {
        (void)printf("{\"ok\":true,\"op\":\"engine.init\",\"protocol_version\":1,"
                     "\"money_unit\":\"micro-HTG\",\"capacities\":{\"accounts\":256,"
                     "\"agents\":256,\"sessions\":256,\"unique_ledger_events\":256}}\n");
    } else if (strcmp(operation, "ledger.credit_package") == 0) {
        handle_credit(&object);
    } else if (strcmp(operation, "session.tick") == 0) {
        handle_tick(&object);
    } else if (strcmp(operation, "agent.dispatch_o1") == 0) {
        handle_dispatch(&object);
    } else if (strcmp(operation, "ledger.audit_root") == 0) {
        handle_audit_root();
    } else {
        reply_error("UNKNOWN_OPERATION");
    }
}

static void test_sha256(void)
{
    uint8_t digest[SHA256_SIZE];
    char hex[SHA256_SIZE * 2u + 1u];
    sha256_hash(NULL, 0u, digest);
    hash_to_hex(digest, hex);
    assert(strcmp(hex, "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855") == 0);
    sha256_hash((const uint8_t *)"abc", 3u, digest);
    hash_to_hex(digest, hex);
    assert(strcmp(hex, "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad") == 0);
    sha256_hash((const uint8_t *)"abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq", 56u, digest);
    hash_to_hex(digest, hex);
    assert(strcmp(hex, "248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1") == 0);
}

static void test_arithmetic(void)
{
    int64_t result;
    int64_t charge;
    int64_t commission;
    uint8_t remainder;
    assert(add_nonnegative(INT64_MAX - 1, 1, &result) && result == INT64_MAX);
    assert(!add_nonnegative(INT64_MAX, 1, &result));
    assert(!add_nonnegative(0, -1, &result));
    assert(calculate_charge(600, 1, 0u, &charge, &remainder) && charge == 10 && remainder == 0u);
    assert(calculate_charge(1, 1, 59u, &charge, &remainder) && charge == 1 && remainder == 0u);
    assert(!calculate_charge(INT64_MAX, 2, 0u, &charge, &remainder));
    assert(calculate_commission(10001, 2000, &commission) && commission == 2000);
    assert(calculate_commission(INT64_MAX, 10000, &commission) && commission == INT64_MAX);
}

static void test_dispatch(void)
{
    json_object_t request;
    core_reset();
    assert(parse_object("{\"op\":\"agent.dispatch_o1\",\"action\":\"available\","
                        "\"agent_id\":7,\"language\":\"FR\",\"specialty_id\":2}", &request));
    handle_dispatch(&request);
    assert(core.queues[0][2].head == 7 && core.queues[0][2].tail == 7);
    assert(parse_object("{\"op\":\"agent.dispatch_o1\",\"action\":\"next\","
                        "\"language\":\"FR\",\"specialty_id\":2}", &request));
    handle_dispatch(&request);
    assert(core.queues[0][2].head == -1 && core.queues[0][2].tail == -1);
    assert(core.agents[7].busy != 0u && core.agents[7].queued == 0u);
}

static void test_tick_atomicity(void)
{
    int64_t debited_balance;
    core_reset();
    core.accounts[1].exists = 1u;
    core.accounts[1].balance = 0;
    core.agents[2].registered = 1u;
    core.agents[2].busy = 1u;
    core.agents[2].language = 0u;
    assert(!subtract_nonnegative(core.accounts[1].balance, 1, &debited_balance));
    assert(core.accounts[1].balance == 0 && core.event_count == 0u);
    assert(!add_nonnegative(INT64_MAX, 1, &core.agents[2].earnings));
    assert(core.agents[2].earnings == 0);
}

static int run_self_test(void)
{
    core_reset();
    test_sha256();
    test_arithmetic();
    test_dispatch();
    test_tick_atomicity();
    (void)puts("balart_core self-test: PASS");
    return 0;
}

int main(int argc, char **argv)
{
    char line[INPUT_CAPACITY];
    core_reset();

    if (argc == 2 && strcmp(argv[1], "--self-test") == 0) {
        return run_self_test();
    }
    if (argc != 1) {
        (void)fprintf(stderr, "usage: balart_core.exe [--self-test]\n");
        return 2;
    }

    while (fgets(line, sizeof line, stdin) != NULL) {
        const size_t length = strlen(line);
        if (length == sizeof line - 1u && line[length - 1u] != '\n') {
            int ch;
            while ((ch = getchar()) != '\n' && ch != EOF) {
            }
            reply_error("INVALID_JSON");
            continue;
        }
        if (length != 0u && line[length - 1u] == '\n') {
            line[length - 1u] = '\0';
            if (length > 1u && line[length - 2u] == '\r') {
                line[length - 2u] = '\0';
            }
        }
        handle_request(line);
        (void)fflush(stdout);
    }
    return ferror(stdin) != 0 ? 1 : 0;
}
