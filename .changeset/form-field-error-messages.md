---
'@workflowbuilder/sdk': minor
---

A form field that fails validation now shows the reason under the field, where it used to show only the error dot, so a rule such as `minimum` or `maximum` no longer has to be guessed. The SDK's texts are translation keys under `validation.fields.*` (English and Polish included), and `errorIndicatorEnabled: false` hides the message together with the dot.
