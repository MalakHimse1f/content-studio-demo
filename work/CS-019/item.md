# CS-019: Every screen cleaned up, prettier and more fun to use

UI refactor

## Intent

Lane's words: "Work through each screen. Its only job is to clean up the UI and make it prettier, and more fun to use. It is not to change functionality in any way." Example: "On backlog, the filter dropdowns are unstyled. The chevron is sitting against the right edge and it's just a raw dropdown. Filters should probably be a combobox instead of dropdowns anyway."

## Definition of done

```gherkin
Scenario: Every screen is looked at
  Given each screen and its states (empty, loading, full, error, phone width, light and dark)
  When it is reviewed
  Then raw or unstyled controls, misaligned buttons, uneven spacing and dull moments are fixed

Scenario: Filters are comboboxes
  Given a filter on any list
  When the person opens it
  Then it is a styled combobox they can type into, with the same choices and the same result as today

Scenario: Nothing works differently
  Given any action a person could take before
  When they take it now
  Then it does the same thing, with the same data, and every test still passes

Scenario: Finished
  Given every scenario above holds
  When it is checked
  Then it is merged to main
```
