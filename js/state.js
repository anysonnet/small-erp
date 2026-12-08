// Shared app state. app.js fills in the functions on start-up.
export const state = {
  session: null,
  profile: null,   // row of public.users for the signed-in user
  settings: null,  // row of public.hotel_settings
  get isAdmin() { return this.profile?.role === 'admin'; },
  get isHousekeeping() { return this.profile?.role === 'housekeeping'; },
  refresh: () => {},       // re-render the current page
  go: (route) => { location.hash = '#/' + route; },
};
