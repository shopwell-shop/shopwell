<?php declare(strict_types=1);

namespace Shopwell\Core\Framework\ApprovalFlow\Diagnostics;

use Shopwell\Core\Framework\Log\Package;

/**
 * Validates node-specific topology after the graph's structure and declarations have been checked.
 *
 * @phpstan-import-type GraphPayload from GraphDiagnostics
 *
 * @internal
 */
#[Package('framework')]
interface GraphTopologyValidator
{
    /**
     * @param GraphPayload $graph
     *
     * @return iterable<GraphViolation>
     */
    public function validate(\stdClass $graph): iterable;
}
