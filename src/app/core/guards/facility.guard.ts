import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { FacilityService } from '../services/facility.service';

/** Pages that work inside a workspace need one selected; otherwise go pick one. */
export const facilityGuard: CanActivateFn = () => {
  const facilities = inject(FacilityService);
  if (facilities.selectedFacility()) return true;
  return inject(Router).createUrlTree(['/facilities']);
};
