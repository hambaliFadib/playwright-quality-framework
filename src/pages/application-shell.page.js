'use strict';

class ApplicationShellPage {
  constructor(page) {
    this.page = page;
    this.readyMarker = page.getByRole('button', { name: /^switch app$/i });
  }
}

module.exports = { ApplicationShellPage };
