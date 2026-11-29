#include <ctype.h>
#include <errno.h>
#include <inttypes.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MERKLE_MAX_LEVELS (sizeof(size_t) * CHAR_BIT)

typedef struct {
  uint32_t state[8];
  uint64_t bit_length;
  uint8_t block[64];
  size_t block_length;
} sha256_context;

typedef struct {
  size_t count;
  _Alignas(64) uint8_t frontier[MERKLE_MAX_LEVELS][32];
} merkle_state;

static const uint32_t sha256_constants[64] = {
  0x428a2f98U, 0x71374491U, 0xb5c0fbcfU, 0xe9b5dba5U,
  0x3956c25bU, 0x59f111f1U, 0x923f82a4U, 0xab1c5ed5U,
  0xd807aa98U, 0x12835b01U, 0x243185beU, 0x550c7dc3U,
  0x72be5d74U, 0x80deb1feU, 0x9bdc06a7U, 0xc19bf174U,
  0xe49b69c1U, 0xefbe4786U, 0x0fc19dc6U, 0x240ca1ccU,
  0x2de92c6fU, 0x4a7484aaU, 0x5cb0a9dcU, 0x76f988daU,
  0x983e5152U, 0xa831c66dU, 0xb00327c8U, 0xbf597fc7U,
  0xc6e00bf3U, 0xd5a79147U, 0x06ca6351U, 0x14292967U,
  0x27b70a85U, 0x2e1b2138U, 0x4d2c6dfcU, 0x53380d13U,
  0x650a7354U, 0x766a0abbU, 0x81c2c92eU, 0x92722c85U,
  0xa2bfe8a1U, 0xa81a664bU, 0xc24b8b70U, 0xc76c51a3U,
  0xd192e819U, 0xd6990624U, 0xf40e3585U, 0x106aa070U,
  0x19a4c116U, 0x1e376c08U, 0x2748774cU, 0x34b0bcb5U,
  0x391c0cb3U, 0x4ed8aa4aU, 0x5b9cca4fU, 0x682e6ff3U,
  0x748f82eeU, 0x78a5636fU, 0x84c87814U, 0x8cc70208U,
  0x90befffaU, 0xa4506cebU, 0xbef9a3f7U, 0xc67178f2U
};

static uint32_t rotate_right(uint32_t value, uint32_t count) {
  return (value >> count) | (value << (32U - count));
}

static void sha256_transform(sha256_context *context, const uint8_t block[64]) {
  uint32_t words[64];
  for (size_t i = 0; i < 16; ++i) {
    size_t offset = i * 4U;
    words[i] = ((uint32_t)block[offset] << 24U)
      | ((uint32_t)block[offset + 1U] << 16U)
      | ((uint32_t)block[offset + 2U] << 8U)
      | (uint32_t)block[offset + 3U];
  }
  for (size_t i = 16; i < 64; ++i) {
    uint32_t s0 = rotate_right(words[i - 15U], 7U)
      ^ rotate_right(words[i - 15U], 18U) ^ (words[i - 15U] >> 3U);
    uint32_t s1 = rotate_right(words[i - 2U], 17U)
      ^ rotate_right(words[i - 2U], 19U) ^ (words[i - 2U] >> 10U);
    words[i] = words[i - 16U] + s0 + words[i - 7U] + s1;
  }

  uint32_t a = context->state[0];
  uint32_t b = context->state[1];
  uint32_t c = context->state[2];
  uint32_t d = context->state[3];
  uint32_t e = context->state[4];
  uint32_t f = context->state[5];
  uint32_t g = context->state[6];
  uint32_t h = context->state[7];

  for (size_t i = 0; i < 64; ++i) {
    uint32_t sum1 = rotate_right(e, 6U) ^ rotate_right(e, 11U) ^ rotate_right(e, 25U);
    uint32_t choice = (e & f) ^ ((~e) & g);
    uint32_t temp1 = h + sum1 + choice + sha256_constants[i] + words[i];
    uint32_t sum0 = rotate_right(a, 2U) ^ rotate_right(a, 13U) ^ rotate_right(a, 22U);
    uint32_t majority = (a & b) ^ (a & c) ^ (b & c);
    uint32_t temp2 = sum0 + majority;
    h = g;
    g = f;
    f = e;
    e = d + temp1;
    d = c;
    c = b;
    b = a;
    a = temp1 + temp2;
  }

  context->state[0] += a;
  context->state[1] += b;
  context->state[2] += c;
  context->state[3] += d;
  context->state[4] += e;
  context->state[5] += f;
  context->state[6] += g;
  context->state[7] += h;
}

static void sha256_init(sha256_context *context) {
  static const uint32_t initial_state[8] = {
    0x6a09e667U, 0xbb67ae85U, 0x3c6ef372U, 0xa54ff53aU,
    0x510e527fU, 0x9b05688cU, 0x1f83d9abU, 0x5be0cd19U
  };
  memcpy(context->state, initial_state, sizeof(initial_state));
  context->bit_length = 0;
  context->block_length = 0;
}

static void sha256_update(sha256_context *context, const uint8_t *data, size_t length) {
  for (size_t i = 0; i < length; ++i) {
    context->block[context->block_length++] = data[i];
    if (context->block_length == sizeof(context->block)) {
      sha256_transform(context, context->block);
      context->bit_length += 512U;
      context->block_length = 0;
    }
  }
}

static void sha256_final(sha256_context *context, uint8_t digest[32]) {
  size_t index = context->block_length;
  context->block[index++] = 0x80U;
  if (index > 56U) {
    while (index < sizeof(context->block)) context->block[index++] = 0;
    sha256_transform(context, context->block);
    index = 0;
  }
  while (index < 56U) context->block[index++] = 0;

  uint64_t total_bits = context->bit_length + (uint64_t)context->block_length * 8U;
  for (size_t i = 0; i < 8; ++i) {
    context->block[63U - i] = (uint8_t)(total_bits >> (i * 8U));
  }
  sha256_transform(context, context->block);

  for (size_t i = 0; i < 8; ++i) {
    digest[i * 4U] = (uint8_t)(context->state[i] >> 24U);
    digest[i * 4U + 1U] = (uint8_t)(context->state[i] >> 16U);
    digest[i * 4U + 2U] = (uint8_t)(context->state[i] >> 8U);
    digest[i * 4U + 3U] = (uint8_t)context->state[i];
  }
}

static void sha256(const uint8_t *data, size_t length, uint8_t digest[32]) {
  sha256_context context;
  sha256_init(&context);
  sha256_update(&context, data, length);
  sha256_final(&context, digest);
}

static void encode_hex(const uint8_t *data, size_t length, char *output) {
  static const char digits[] = "0123456789abcdef";
  for (size_t i = 0; i < length; ++i) {
    output[i * 2U] = digits[data[i] >> 4U];
    output[i * 2U + 1U] = digits[data[i] & 0x0fU];
  }
  output[length * 2U] = '\0';
}

static int hex_value(char value) {
  unsigned char character = (unsigned char)value;
  if (character >= (unsigned char)'0' && character <= (unsigned char)'9') return character - (unsigned char)'0';
  character = (unsigned char)tolower(character);
  if (character >= (unsigned char)'a' && character <= (unsigned char)'f') return character - (unsigned char)'a' + 10;
  return -1;
}

static int decode_hex(const char *text, uint8_t **data, size_t *length) {
  size_t text_length = strlen(text);
  if ((text_length % 2U) != 0U) return 0;
  *length = text_length / 2U;
  *data = (uint8_t *)malloc(*length == 0U ? 1U : *length);
  if (*data == NULL) return 0;
  for (size_t i = 0; i < *length; ++i) {
    int high = hex_value(text[i * 2U]);
    int low = hex_value(text[i * 2U + 1U]);
    if (high < 0 || low < 0) {
      free(*data);
      *data = NULL;
      return 0;
    }
    (*data)[i] = (uint8_t)((unsigned int)high * 16U + (unsigned int)low);
  }
  return 1;
}

static void hash_leaf(const uint8_t *data, size_t length, uint8_t digest[32]) {
  sha256_context context;
  const uint8_t prefix = 0;
  sha256_init(&context);
  sha256_update(&context, &prefix, 1U);
  sha256_update(&context, data, length);
  sha256_final(&context, digest);
}

static void hash_parent(const uint8_t left[32], const uint8_t right[32], uint8_t digest[32]) {
  uint8_t node[65];
  node[0] = 1U;
  memcpy(node + 1U, left, 32U);
  memcpy(node + 33U, right, 32U);
  sha256(node, sizeof(node), digest);
}

static int append_leaf(merkle_state *state, const uint8_t *data, size_t length,
                       uint8_t digest[32]) {
  if (state == NULL || state->count == SIZE_MAX) return 0;
  uint8_t carry[32];
  hash_leaf(data, length, carry);
  memcpy(digest, carry, sizeof(carry));
  size_t occupied = state->count;
  size_t level = 0;
  while ((occupied & (size_t)1U) != 0U) {
    if (level + 1U >= MERKLE_MAX_LEVELS) return 0;
    uint8_t parent[32];
    hash_parent(state->frontier[level], carry, parent);
    memcpy(carry, parent, sizeof(parent));
    occupied >>= 1U;
    ++level;
  }
  memcpy(state->frontier[level], carry, sizeof(carry));
  ++state->count;
  return 1;
}

static int merkle_root(const merkle_state *state, uint8_t root[32]) {
  if (state == NULL || root == NULL) return 0;
  if (state->count == 0U) {
    sha256(NULL, 0U, root);
    return 1;
  }
  uint8_t accumulator[32];
  size_t accumulator_level = 0;
  int has_accumulator = 0;
  for (size_t level = 0; level < MERKLE_MAX_LEVELS; ++level) {
    if (((state->count >> level) & (size_t)1U) == 0U) continue;
    if (!has_accumulator) {
      memcpy(accumulator, state->frontier[level], sizeof(accumulator));
      accumulator_level = level;
      has_accumulator = 1;
      continue;
    }
    while (accumulator_level < level) {
      uint8_t parent[32];
      hash_parent(accumulator, accumulator, parent);
      memcpy(accumulator, parent, sizeof(parent));
      ++accumulator_level;
    }
    uint8_t parent[32];
    hash_parent(state->frontier[level], accumulator, parent);
    memcpy(accumulator, parent, sizeof(parent));
    accumulator_level = level + 1U;
  }
  if (!has_accumulator) return 0;
  memcpy(root, accumulator, sizeof(accumulator));
  return 1;
}

static int validate_plan(int64_t minutes, int64_t amount_htg,
                         int64_t *amount_minor, int64_t *amount_micro_htg,
                         int64_t *seconds) {
  int64_t expected_amount;
  switch (minutes) {
    case 10: expected_amount = 250; break;
    case 20: expected_amount = 450; break;
    case 30: expected_amount = 650; break;
    default: return 0;
  }
  if (amount_htg != expected_amount || amount_htg > INT64_MAX / 100) return 0;
  if (amount_htg > INT64_MAX / INT64_C(1000000)) return 0;
  *amount_minor = amount_htg * 100;
  *amount_micro_htg = amount_htg * INT64_C(1000000);
  *seconds = minutes * 60;
  return 1;
}

static const char *skip_spaces(const char *text) {
  while (*text == ' ' || *text == '\t') ++text;
  return text;
}

static int parse_int64_pair(const char *text, int64_t *first, int64_t *second) {
  char *end = NULL;
  errno = 0;
  intmax_t first_value = strtoimax(text, &end, 10);
  if (errno != 0 || end == text || first_value < INT64_MIN || first_value > INT64_MAX) return 0;

  const char *second_start = skip_spaces(end);
  if (second_start == end) return 0;
  errno = 0;
  intmax_t second_value = strtoimax(second_start, &end, 10);
  if (errno != 0 || end == second_start || second_value < INT64_MIN || second_value > INT64_MAX) return 0;
  if (*skip_spaces(end) != '\0') return 0;

  *first = (int64_t)first_value;
  *second = (int64_t)second_value;
  return 1;
}

static int run_self_test(void) {
  static const uint8_t abc[] = { 'a', 'b', 'c' };
  static const uint8_t expected[32] = {
    0xbaU, 0x78U, 0x16U, 0xbfU, 0x8fU, 0x01U, 0xcfU, 0xeaU,
    0x41U, 0x41U, 0x40U, 0xdeU, 0x5dU, 0xaeU, 0x22U, 0x23U,
    0xb0U, 0x03U, 0x61U, 0xa3U, 0x96U, 0x17U, 0x7aU, 0x9cU,
    0xb4U, 0x10U, 0xffU, 0x61U, 0xf2U, 0x00U, 0x15U, 0xadU
  };
  uint8_t actual[32];
  uint8_t leaf[32];
  uint8_t root[32];
  merkle_state state = { 0 };
  int64_t amount_minor = 0;
  int64_t amount_micro_htg = 0;
  int64_t seconds = 0;

  sha256(abc, sizeof(abc), actual);
  if (memcmp(actual, expected, sizeof(expected)) != 0) return 0;
  if (!validate_plan(10, 250, &amount_minor, &amount_micro_htg, &seconds)
      || amount_minor != 25000 || amount_micro_htg != INT64_C(250000000)
      || seconds != 600) return 0;
  if (!append_leaf(&state, abc, sizeof(abc), leaf)
      || !merkle_root(&state, root)
      || state.count != 1U || memcmp(leaf, root, sizeof(root)) != 0) return 0;

  static const uint8_t def[] = { 'd', 'e', 'f' };
  static const uint8_t ghi[] = { 'g', 'h', 'i' };
  uint8_t first_leaf[32];
  uint8_t second_leaf[32];
  uint8_t third_leaf[32];
  uint8_t left[32];
  uint8_t right[32];
  uint8_t expected_root[32];
  state.count = 0;
  if (!append_leaf(&state, abc, sizeof(abc), first_leaf)
      || !append_leaf(&state, def, sizeof(def), second_leaf)
      || !append_leaf(&state, ghi, sizeof(ghi), third_leaf)) return 0;
  hash_parent(first_leaf, second_leaf, left);
  hash_parent(third_leaf, third_leaf, right);
  hash_parent(left, right, expected_root);
  return merkle_root(&state, root) && state.count == 3U
    && memcmp(root, expected_root, sizeof(root)) == 0;
}

int main(int argc, char **argv) {
  if (argc == 2 && strcmp(argv[1], "--self-test") == 0) {
    if (!run_self_test()) {
      (void)fprintf(stderr, "BALART_CORE_SELF_TEST_FAILED\n");
      return EXIT_FAILURE;
    }
    (void)puts("BALART_CORE_SELF_TEST_PASS");
    return EXIT_SUCCESS;
  }
  if (argc != 1) {
    (void)fprintf(stderr, "Usage: balart_core [--self-test]\n");
    return EXIT_FAILURE;
  }

  merkle_state state = { 0 };
  char line[131072];
  while (fgets(line, sizeof(line), stdin) != NULL) {
    size_t line_length = strlen(line);
    if (line_length > 0U && line[line_length - 1U] == '\n') line[--line_length] = '\0';
    if (line_length > 0U && line[line_length - 1U] == '\r') line[--line_length] = '\0';

    if (strcmp(line, "PING") == 0) {
      (void)puts("{\"ok\":true,\"pong\":true}");
      (void)fflush(stdout);
      continue;
    }

    switch (line[0]) {
      case 'A': {
        uint8_t *data = NULL;
        size_t data_length = 0;
        uint8_t leaf[32];
        char leaf_hex[65];
        if (line_length < 2U || line[1] != ' '
            || !decode_hex(line + 2U, &data, &data_length)
            || !append_leaf(&state, data, data_length, leaf)) {
          free(data);
          (void)puts("{\"ok\":false,\"error\":\"invalid_append\"}");
          (void)fflush(stdout);
          break;
        }
        free(data);
        encode_hex(leaf, sizeof(leaf), leaf_hex);
        (void)printf("{\"ok\":true,\"count\":%zu,\"leaf\":\"%s\"}\n", state.count, leaf_hex);
        (void)fflush(stdout);
        break;
      }
      case 'P': {
        int64_t minutes = 0;
        int64_t amount_htg = 0;
        int64_t amount_minor = 0;
        int64_t amount_micro_htg = 0;
        int64_t seconds = 0;
        if (line_length < 4U || line[1] != ' '
            || !parse_int64_pair(line + 2U, &minutes, &amount_htg)
            || !validate_plan(minutes, amount_htg, &amount_minor, &amount_micro_htg, &seconds)) {
          (void)puts("{\"ok\":false,\"error\":\"invalid_plan\"}");
          (void)fflush(stdout);
          break;
        }
        (void)printf("{\"ok\":true,\"amount_minor\":%" PRId64
          ",\"amount_micro_htg\":%" PRId64 ",\"seconds\":%" PRId64 "}\n",
          amount_minor, amount_micro_htg, seconds);
        (void)fflush(stdout);
        break;
      }
      case 'R': {
        uint8_t root[32];
        char root_hex[65];
        if (line_length != 1U || !merkle_root(&state, root)) {
          (void)puts("{\"ok\":false,\"error\":\"root_unavailable\"}");
          (void)fflush(stdout);
          break;
        }
        encode_hex(root, sizeof(root), root_hex);
        (void)printf("{\"ok\":true,\"count\":%zu,\"root\":\"%s\"}\n", state.count, root_hex);
        (void)fflush(stdout);
        break;
      }
      default:
        (void)puts("{\"ok\":false,\"error\":\"unknown_command\"}");
        (void)fflush(stdout);
        break;
    }
  }
  return EXIT_SUCCESS;
}
