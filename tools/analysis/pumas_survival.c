/* Muons through standard rock with PUMAS (spec 0114). PUMAS is LGPL and is not part of this repository.
 *
 *   git clone https://github.com/niess/pumas && git clone https://github.com/niess/pumas-materials
 *   gcc -O2 -I pumas/include pumas_survival.c pumas/src/pumas.c -lm -o pumas_survival
 *   ./pumas_survival range    <mdf.xml> <dedx folder> <E GeV>...            > pumas-range.csv
 *   ./pumas_survival survival <mdf.xml> <dedx folder> <muons> <seed> <X g/cm2>... > pumas-survival.csv
 *
 * range:    kinetic energy and CSDA range.
 * survival: how many of the muons sent straight into X come out, with random energy losses, for initial
 *           kinetic energies from 0.7 to 100 times the CSDA threshold of X. Scattering and decay are off.
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "pumas.h"

#define ENERGIES 40

static struct pumas_physics *physics = NULL;
static struct pumas_medium rock = {0, NULL};

static enum pumas_step infinite_rock(struct pumas_context *context, struct pumas_state *state,
                                     struct pumas_medium **medium, double *step) {
  (void)context;
  (void)state;
  if (medium != NULL) *medium = &rock;
  if (step != NULL) *step = 0.;
  return PUMAS_STEP_CHECK;
}

int main(int argc, char **argv) {
  if (argc < 5) {
    fprintf(stderr, "usage: see the head of this file\n");
    return 2;
  }
  pumas_physics_create(&physics, PUMAS_PARTICLE_MUON, argv[2], argv[3], NULL);
  pumas_physics_material_index(physics, "StandardRock", &rock.material);
  printf("# PUMAS %d.%d.%d, StandardRock\n", PUMAS_VERSION_MAJOR, PUMAS_VERSION_MINOR,
         PUMAS_VERSION_PATCH);

  if (strcmp(argv[1], "range") == 0) {
    printf("kinetic_gev,range_gcm2\n");
    for (int i = 4; i < argc; i++) {
      double range;
      pumas_physics_property_range(physics, PUMAS_MODE_CSDA, rock.material, atof(argv[i]), &range);
      printf("%s,%.6g\n", argv[i], range / 10.); /* kg/m2 to g/cm2 */
    }
  } else {
    const long muons = atol(argv[4]);
    const unsigned long seed = strtoul(argv[5], NULL, 10);
    struct pumas_context *context;
    pumas_context_create(&context, physics, 0);
    pumas_context_random_seed_set(context, &seed);
    context->mode.energy_loss = PUMAS_MODE_STRAGGLED;
    context->mode.direction = PUMAS_MODE_FORWARD;
    context->mode.scattering = PUMAS_MODE_DISABLED;
    context->mode.decay = PUMAS_MODE_DISABLED;
    context->medium = &infinite_rock;
    context->event = PUMAS_EVENT_LIMIT_GRAMMAGE;
    printf("# straggled losses, no scattering, no decay, %ld muons per energy, seed %lu\n", muons, seed);
    printf("opacity_gcm2,kinetic_gev,sent,crossed\n");
    for (int i = 6; i < argc; i++) {
      double threshold;
      context->limit.grammage = atof(argv[i]) * 10.;
      pumas_physics_property_kinetic_energy(physics, PUMAS_MODE_CSDA, rock.material,
                                            context->limit.grammage, &threshold);
      for (int k = 0; k < ENERGIES; k++) {
        /* Half of the energies within a factor 2 of the threshold, where the answer changes. */
        const int near = ENERGIES / 2;
        const double factor = k < near ? 0.7 * pow(2. / 0.7, (double)k / near)
                                       : 2. * pow(50., (double)(k - near) / (ENERGIES - near - 1));
        long crossed = 0;
        for (long n = 0; n < muons; n++) {
          struct pumas_state state = {.charge = n % 2 ? 1. : -1.,
                                      .energy = threshold * factor,
                                      .weight = 1.,
                                      .direction = {0., 0., -1.}};
          enum pumas_event event;
          pumas_context_transport(context, &state, &event, NULL);
          if (event == PUMAS_EVENT_LIMIT_GRAMMAGE && state.energy > 0.) crossed++;
        }
        printf("%s,%.6g,%ld,%ld\n", argv[i], threshold * factor, muons, crossed);
      }
    }
    pumas_context_destroy(&context);
  }
  pumas_physics_destroy(&physics);
  return 0;
}
