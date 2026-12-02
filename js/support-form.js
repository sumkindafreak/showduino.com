// Support form handler (W08). Moved out of support.html so it is covered by
// script-src 'self' and needs no CSP inline-script hash. The form opens the
// visitor's email app with the details filled in; nothing is uploaded.
(function () {
  'use strict';

  var form = document.getElementById('support-form');
  if (!form) return;

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    var name = document.getElementById('support-name').value.trim();
    var email = document.getElementById('support-email').value.trim();
    var topic = document.getElementById('support-topic').value;
    var message = document.getElementById('support-message').value.trim();
    var subject = encodeURIComponent('Showduino support: ' + topic);
    var body = encodeURIComponent('Name: ' + name + '\nEmail: ' + email + '\nTopic: ' + topic + '\n\n' + message);
    window.location.href = 'mailto:showduino38@gmail.com?subject=' + subject + '&body=' + body;
  });
})();
