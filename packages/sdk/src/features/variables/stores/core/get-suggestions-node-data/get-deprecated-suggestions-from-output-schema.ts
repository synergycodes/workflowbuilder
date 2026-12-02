import type { FlattenedPropertiesIndex } from '@workflow-builder/types/variables/node-output-schema';

import { filterEmpty } from '../../../../../utils/array';
import { keyToLabel, truncate } from '../../../../../utils/text';
import type { VariableSuggestion } from '../../../components/variable-text/variable-text.types';
import { VARIABLE_DELIMITER } from '../../../constants';
import { getVariableReferenceWithoutBracketsForNode } from '../../../utils/keys/get-variable-reference-without-brackets-for-node';

type Params = {
  properties: FlattenedPropertiesIndex;
  nodeId: string;
  nodeLabel: string;
};

/** Suggestions for the flat `properties` of the 3.0 `outputSchema` shape, which goes in the next major release. */
export function getDeprecatedSuggestionsFromOutputSchema({
  nodeId,
  nodeLabel,
  properties,
}: Params): VariableSuggestion[] {
  return Object.entries(properties)
    .map(([propertyKey, property]) =>
      property
        ? {
            id: getVariableReferenceWithoutBracketsForNode({ nodeId, propertyName: propertyKey }),
            display: [truncate(nodeLabel, 15), truncate(property.label || keyToLabel(propertyKey), 15)]
              .filter(Boolean)
              .join(VARIABLE_DELIMITER),
            label: property.label || truncate(property.label || keyToLabel(propertyKey), 25),
            description: property.description,
            type: property.type,
          }
        : undefined,
    )
    .filter(filterEmpty);
}
