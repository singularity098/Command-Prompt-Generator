/* Which version and build this is. The version is set here; the build is filled in when the site is
   published (.github/workflows/pages.yml), and stays 0 ("Local build") everywhere else. */
(function (PG) {
  'use strict';
  PG.version = { version: '0.1.0', build: 0 };
  PG.versionLine = function (v) {
    v = v || PG.version;
    return 'Version ' + v.version + ' · ' + (v.build ? 'Build ' + v.build : 'Local build');
  };
})(window.PG = window.PG || {});
