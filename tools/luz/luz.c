// Ray tracer behind bake.mjs. gcc -O3 -march=native -ffast-math -fopenmp luz.c -lm -o luz ; ./luz <folder with the arrays bake.mjs wrote> <rays> [q]
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <float.h>
#include <omp.h>
typedef unsigned char u8; typedef unsigned u32;
static char *D; static long flen;
static void *rd(const char *n) { char p[600]; snprintf(p, 600, "%s/%s", D, n); FILE *f = fopen(p, "rb"); if (!f) { perror(p); exit(1); } fseek(f, 0, 2); flen = ftell(f); rewind(f); void *b = malloc(flen + 16); if (fread(b, 1, flen, f) != (size_t)flen) exit(1); fclose(f); return b; }
static void wr(const char *n, void *b, long s) { char p[600]; snprintf(p, 600, "%s/%s", D, n); FILE *f = fopen(p, "wb"); fwrite(b, 1, s, f); fclose(f); }
static float *P, *N, *UV, *TI, *ENV, *AVG, *PR; static u8 *LA, *LEAF; static u32 *IX; static int nv, nt, np, EW, EH, LW, LH;
static float SUN[3], SRGB[3]; static int bare;
typedef struct { float lo[3]; int a; float hi[3]; int n; } Node;   // n>0: leaf with n triangles from a; else children a, a+1
static Node *B; static int nb = 1, *T; static float *C;
static void bounds(Node *q, int a, int n) { for (int k = 0; k < 3; k++) q->lo[k] = FLT_MAX, q->hi[k] = -FLT_MAX; for (int i = a; i < a + n; i++) for (int v = 0; v < 3; v++) for (int k = 0; k < 3; k++) { float x = P[IX[T[i] * 3 + v] * 3 + k]; if (x < q->lo[k]) q->lo[k] = x; if (x > q->hi[k]) q->hi[k] = x; } q->a = a; q->n = n; }
static float area(const float *l, const float *h) { float x = h[0] - l[0], y = h[1] - l[1], z = h[2] - l[2]; return x < 0 ? 0 : x * y + y * z + z * x; }
static void split(int id) {
  Node *q = &B[id]; int a = q->a, n = q->n; if (n <= 4) return; float lo[3], hi[3]; for (int k = 0; k < 3; k++) lo[k] = FLT_MAX, hi[k] = -FLT_MAX; for (int i = a; i < a + n; i++) for (int k = 0; k < 3; k++) { float x = C[T[i] * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; }
  float best = area(q->lo, q->hi) * n; int bk = -1, bs = 0;
  for (int k = 0; k < 3; k++) { float w = hi[k] - lo[k]; if (w < 1e-6f) continue; struct { float l[3], h[3]; int n; } b[16]; for (int s = 0; s < 16; s++) { b[s].n = 0; for (int j = 0; j < 3; j++) b[s].l[j] = FLT_MAX, b[s].h[j] = -FLT_MAX; }
    for (int i = a; i < a + n; i++) { int s = (int)((C[T[i] * 3 + k] - lo[k]) / w * 15.99f); b[s].n++; for (int v = 0; v < 3; v++) for (int j = 0; j < 3; j++) { float x = P[IX[T[i] * 3 + v] * 3 + j]; if (x < b[s].l[j]) b[s].l[j] = x; if (x > b[s].h[j]) b[s].h[j] = x; } }
    float ra[16]; int rn[16]; float l[3] = {FLT_MAX, FLT_MAX, FLT_MAX}, h[3] = {-FLT_MAX, -FLT_MAX, -FLT_MAX}; int c = 0; for (int s = 15; s > 0; s--) { for (int j = 0; j < 3; j++) { l[j] = fminf(l[j], b[s].l[j]); h[j] = fmaxf(h[j], b[s].h[j]); } c += b[s].n; ra[s] = area(l, h); rn[s] = c; }
    for (int j = 0; j < 3; j++) l[j] = FLT_MAX, h[j] = -FLT_MAX; c = 0; for (int s = 0; s < 15; s++) { for (int j = 0; j < 3; j++) { l[j] = fminf(l[j], b[s].l[j]); h[j] = fmaxf(h[j], b[s].h[j]); } c += b[s].n; float e = area(l, h) * c + ra[s + 1] * rn[s + 1]; if (c && rn[s + 1] && e < best) best = e, bk = k, bs = s; } }
  int m; if (bk < 0) { if (n <= 12) return; m = n / 2; } else { int i = a, j = a + n - 1; float w = hi[bk] - lo[bk]; while (i <= j) { int s = (int)((C[T[i] * 3 + bk] - lo[bk]) / w * 15.99f); if (s <= bs) i++; else { int t = T[i]; T[i] = T[j]; T[j--] = t; } } m = i - a; }
  int l = nb; nb += 2; bounds(&B[l], a, m); bounds(&B[l + 1], a + m, n - m); q->a = l; q->n = 0; split(l); split(l + 1); }
typedef struct { float t, u, v; int f; } Hit;
static int leafcut(int f, float u, float v) { u32 *i = IX + f * 3; float w = 1 - u - v, x = UV[i[0] * 2] * w + UV[i[1] * 2] * u + UV[i[2] * 2] * v, y = UV[i[0] * 2 + 1] * w + UV[i[1] * 2 + 1] * u + UV[i[2] * 2 + 1] * v; int a = (int)(x * LW), b = (int)(y * LH); a = a < 0 ? 0 : a >= LW ? LW - 1 : a; b = b < 0 ? 0 : b >= LH ? LH - 1 : b; return LEAF[b * LW + a] < 115; }
static int cast(const float *o, const float *d, float far, int any, Hit *h) {
  float iv[3] = {1 / (fabsf(d[0]) < 1e-9f ? 1e-9f : d[0]), 1 / (fabsf(d[1]) < 1e-9f ? 1e-9f : d[1]), 1 / (fabsf(d[2]) < 1e-9f ? 1e-9f : d[2])}; int st[96], sp = 0, cur = 0; h->t = far; h->f = -1;
  for (;;) { Node *q = &B[cur];
    if (q->n) { for (int i = q->a; i < q->a + q->n; i++) { int f = T[i]; float *A = P + IX[f * 3] * 3, *E = P + IX[f * 3 + 1] * 3, *G = P + IX[f * 3 + 2] * 3; float e1[3] = {E[0] - A[0], E[1] - A[1], E[2] - A[2]}, e2[3] = {G[0] - A[0], G[1] - A[1], G[2] - A[2]}, p[3] = {d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]}, det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2]; if (fabsf(det) < 1e-12f) continue; float s = 1 / det, tv[3] = {o[0] - A[0], o[1] - A[1], o[2] - A[2]}, u = (tv[0] * p[0] + tv[1] * p[1] + tv[2] * p[2]) * s; if (u < 0 || u > 1) continue; float r[3] = {tv[1] * e1[2] - tv[2] * e1[1], tv[2] * e1[0] - tv[0] * e1[2], tv[0] * e1[1] - tv[1] * e1[0]}, v = (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]) * s; if (v < 0 || u + v > 1) continue; float t = (e2[0] * r[0] + e2[1] * r[1] + e2[2] * r[2]) * s; if (t < 1e-4f || t >= h->t) continue; if (LA[IX[f * 3]] == 20 && (bare || leafcut(f, u, v))) continue; h->t = t; h->u = u; h->v = v; h->f = f; if (any) return 1; } }
    else { float t0[2]; int c = q->a; for (int k = 0; k < 2; k++) { Node *n = &B[c + k]; float a = 0, b = h->t; for (int j = 0; j < 3; j++) { float x = (n->lo[j] - o[j]) * iv[j], y = (n->hi[j] - o[j]) * iv[j]; if (x > y) { float z = x; x = y; y = z; } if (x > a) a = x; if (y < b) b = y; } t0[k] = a <= b ? a : FLT_MAX; }
      int n = t0[1] < t0[0]; if (t0[n] < FLT_MAX) { if (t0[!n] < FLT_MAX) st[sp++] = c + !n; cur = c + n; continue; } }
    if (!sp) break; cur = st[--sp]; }
  return h->f >= 0; }
static float ham(u32 i) { i = (i << 16) | (i >> 16); i = ((i & 0x55555555) << 1) | ((i & 0xAAAAAAAA) >> 1); i = ((i & 0x33333333) << 2) | ((i & 0xCCCCCCCC) >> 2); i = ((i & 0x0F0F0F0F) << 4) | ((i & 0xF0F0F0F0) >> 4); i = ((i & 0x00FF00FF) << 8) | ((i & 0xFF00FF00) >> 8); return i * 2.3283064365386963e-10f; }
// Radiance sent back along the ray: the sun if it reaches the point, plus the light gathered in the pass before. 0: seen from inside, skip.
static int radiance(const float *o, const float *d, const Hit *h, const float *E0, float *out) {
  u32 *i = IX + h->f * 3; int la = LA[i[0]]; if (la == 255) { out[0] = out[1] = .025f; out[2] = .027f; return 1; } float *n = N + i[0] * 3, fc = n[0] * d[0] + n[1] * d[1] + n[2] * d[2]; int fol = la == 20; if (fc > .05f && !fol) return 0; float s = fc > 0 ? -1 : 1, nl = (n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2]) * s, w = 1 - h->u - h->v, sun = 0; if (fol && nl < .25f) nl = .25f;
  if (nl > 0) { float q[3]; for (int k = 0; k < 3; k++) q[k] = o[k] + d[k] * h->t + n[k] * s * .02f; Hit g; if (!cast(q, SUN, 1e9f, 1, &g)) sun = nl; }
  static const float GR[3] = {.045f, .075f, .02f}; for (int k = 0; k < 3; k++) { float a = fol ? GR[k] : fminf(.75f, AVG[la * 3 + k] * TI[i[0] * 3 + k]), e = E0 ? E0[i[0] * 4 + k] * w + E0[i[1] * 4 + k] * h->u + E0[i[2] * 4 + k] * h->v : .3f; out[k] = a * (sun * SRGB[k] + fmaxf(0, e)) * .31831f; } return 1; }
static void gather(const float *E0, float *O, int rays) {
#pragma omp parallel for schedule(dynamic, 512)
  for (int v = 0; v < nv; v++) { if (LA[v] == 255) { O[v * 4 + 3] = 0; continue; } float *n = N + v * 3, o[3], a[3], c[3], R[3] = {0}; for (int k = 0; k < 3; k++) o[k] = P[v * 3 + k] + n[k] * .02f; if (fabsf(n[1]) > .9f) a[0] = 0, a[1] = -n[2], a[2] = n[1]; else a[0] = n[2], a[1] = 0, a[2] = -n[0]; float l = 1 / (sqrtf(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) + 1e-9f); for (int k = 0; k < 3; k++) a[k] *= l; c[0] = n[1] * a[2] - n[2] * a[1]; c[1] = n[2] * a[0] - n[0] * a[2]; c[2] = n[0] * a[1] - n[1] * a[0]; int back = 0;
    for (int k = 0; k < rays; k++) { float u = (k + .5f) / rays, g = 6.2831853f * ham(k), r = sqrtf(u), x = r * cosf(g), y = r * sinf(g), z = sqrtf(1 - u), d[3], e[3]; for (int j = 0; j < 3; j++) d[j] = a[j] * x + c[j] * y + n[j] * z; Hit h; if (!cast(o, d, 1e9f, 0, &h)) { float az = atan2f(d[2], d[0]) / 6.2831853f + .5f, el = .5f - asinf(fmaxf(-1, fminf(1, d[1]))) / 3.14159265f; int q = ((int)fminf(EH - 1, el * EH) * EW + (int)fminf(EW - 1, az * EW)) * 3; for (int j = 0; j < 3; j++) R[j] += ENV[q + j]; continue; } if (!radiance(o, d, &h, E0, e)) { if (h.t < 3) back++; continue; } for (int j = 0; j < 3; j++) R[j] += e[j]; }
    if (back > rays * .35f && LA[v] != 20) { O[v * 4 + 3] = -1; continue; } for (int j = 0; j < 3; j++) O[v * 4 + j] = R[j] * 3.14159265f / (rays - back > 1 ? rays - back : 1); float s = 0; for (int k = 0; k < 4; k++) { float j = .008f, d[3] = {SUN[0] + (k & 1 ? j : -j), SUN[1] + (k & 2 ? j : -j), SUN[2] + (k & 1 ? -j : j)}; Hit h; if (!cast(o, d, 1e9f, 1, &h)) s += .25f; } O[v * 4 + 3] = s; } }
// vertices buried in other geometry take the light of their neighbours
static void heal(float *o) { float *acc = calloc(nv * 5L, 4); for (int pass = 0; pass < 6; pass++) { memset(acc, 0, nv * 20L); int left = 0; for (long k = 0; k < nt * 3L; k += 3) for (int a = 0; a < 3; a++) { u32 v = IX[k + a]; if (o[v * 4 + 3] >= 0) continue; for (int b = 1; b < 3; b++) { u32 u = IX[k + (a + b) % 3]; if (o[u * 4 + 3] >= 0) { for (int c = 0; c < 4; c++) acc[v * 5L + c] += o[u * 4 + c]; acc[v * 5L + 4]++; left++; } } } if (!left) break; for (int v = 0; v < nv; v++) if (acc[v * 5L + 4]) for (int c = 0; c < 4; c++) o[v * 4 + c] = acc[v * 5L + c] / acc[v * 5L + 4]; } for (int v = 0; v < nv; v++) if (o[v * 4 + 3] < 0) for (int c = 0; c < 4; c++) o[v * 4 + c] = .02f; free(acc); }
int main(int argc, char **argv) {
  D = argv[1]; int rays = atoi(argv[2]); float *I = rd("info.f32"); EW = I[0]; EH = I[1]; LW = I[2]; LH = I[3]; for (int k = 0; k < 3; k++) SUN[k] = I[4 + k], SRGB[k] = I[7 + k];
  P = rd("p.f32"); nv = flen / 12; N = rd("n.f32"); UV = rd("uv.f32"); TI = rd("tint.f32"); LA = rd("layer.u8"); IX = rd("ix.u32"); nt = flen / 12; ENV = rd("env.f32"); AVG = rd("avg.f32"); LEAF = rd("leaf.u8");
  T = malloc(nt * 4L); C = malloc(nt * 12L); B = malloc(sizeof(Node) * 2L * nt); for (int f = 0; f < nt; f++) { T[f] = f; for (int k = 0; k < 3; k++) C[f * 3 + k] = (P[IX[f * 3] * 3 + k] + P[IX[f * 3 + 1] * 3 + k] + P[IX[f * 3 + 2] * 3 + k]) / 3; } bounds(&B[0], 0, nt); split(0); double t0 = omp_get_wtime(); printf("nodes %d\n", nb);
  if (argc > 3) { // query mode, leaves left out: rays.f32 holds origin, direction, reach; hits.f32 gets distance (or -1), layer, normal, vertex
    bare = 1; float *q = rd("rays.f32"); long n = flen / 28; float *o = malloc(n * 24);
#pragma omp parallel for schedule(dynamic, 256)
    for (long i = 0; i < n; i++) { Hit h; o[i * 6] = -1; if (cast(q + i * 7, q + i * 7 + 3, q[i * 7 + 6], 0, &h)) { u32 v = IX[h.f * 3]; o[i * 6] = h.t; o[i * 6 + 1] = LA[v]; for (int k = 0; k < 3; k++) o[i * 6 + 2 + k] = LA[v] == 255 ? 0 : N[v * 3 + k]; o[i * 6 + 5] = v; } } wr("hits.f32", o, n * 24); return 0; }
  float *E1 = calloc(nv * 4L, 4), *E2 = calloc(nv * 4L, 4); gather(NULL, E1, 24); heal(E1); printf("pass 1 %.0f s\n", omp_get_wtime() - t0); fflush(stdout); gather(E1, E2, rays); heal(E2); printf("pass 2 %.0f s\n", omp_get_wtime() - t0); wr("light.f32", E2, nv * 16L);
  PR = rd("probes.f32"); np = flen / 12; int W = 32, H = 16, S = 16; float *O = calloc(np * W * H * 4L, 4);
#pragma omp parallel for schedule(dynamic, 1)
  for (int l = 0; l < np; l++) for (int q = 0; q < W * H; q++) { float *c = O + (l * W * H + q) * 4L, sky = 0; for (int k = 0; k < S; k++) { float az = (((q % W) + (k + .5f) / S) / W - .5f) * 6.2831853f, el = ((q / W + ham(k)) / H - .5f) * 3.14159265f, d[3] = {cosf(el) * cosf(az), sinf(el), cosf(el) * sinf(az)}, e[3]; Hit h; if (!cast(PR + l * 3, d, 150, 0, &h)) { sky++; continue; } if (radiance(PR + l * 3, d, &h, E2, e)) for (int j = 0; j < 3; j++) c[j] += e[j]; } for (int j = 0; j < 3; j++) c[j] /= S - sky > 0 ? S - sky : 1; c[3] = sky / S; }
  wr("probe.f32", O, np * W * H * 16L); printf("probes %d, %.0f s\n", np, omp_get_wtime() - t0); return 0; }
