<?php declare(strict_types=1);

namespace Shopwell\Core\System\Payment\Transfer\Approval;

use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonException;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\ApprovalFlow\Node\Compilation\NodeCompiler;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
class PaymentTransferAmountNodeCompiler implements NodeCompiler
{
    public function __construct(
        private readonly NodeTypeRegistry $nodeTypes,
        private readonly GraphJsonDecoder $jsonDecoder,
        private readonly GraphSchemaValidator $schemas,
    ) {
    }

    public function getTypes(): array
    {
        return [PaymentTransferAmountNodeConfiguration::TYPE => [PaymentTransferAmountNodeConfiguration::VERSION]];
    }

    public function compile(string $type, string $version, string $configurationJson): PaymentTransferAmountNodeConfiguration
    {
        try {
            $configuration = $this->jsonDecoder->decode($configurationJson);
        } catch (GraphJsonException $exception) {
            $violation = $exception->violation;
            throw PaymentTransferApprovalException::invalidAmountBranchConfiguration($violation->path, $violation->message, $exception);
        }

        $specification = $this->nodeTypes->get($type, $version);
        $violations = $this->schemas->validate($configuration, $specification->configurationSchema);
        if ($violations !== []) {
            $violation = $violations[0];
            throw PaymentTransferApprovalException::invalidAmountBranchConfiguration($violation->path, $violation->message);
        }

        /** @var object{currency: string, threshold: int|float}&\stdClass $configuration */
        return new PaymentTransferAmountNodeConfiguration($configuration->currency, (int) $configuration->threshold);
    }
}
