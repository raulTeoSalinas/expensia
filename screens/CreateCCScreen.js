import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { router, useLocalSearchParams } from 'expo-router'
import Text from '@components/Text'
import { Button, Screen } from '@components/ui'
import { peek, release, stash } from '@utils/routeHandoff'
import { es, en } from '@utils/languages'
import haptics from '@utils/haptics'
import { space } from '@theme/tokens'
import { captureSupported } from '../services/applePayCapture'
import { AccountSheet, appendAccount, OnboardingAccountRow, OnboardingHeading, OnboardingRowList, QuickAddChips, SplitBar } from './CreateAccountsScreen'

const CreateCCScreen = () => {
  const { userName = '', language = 'en', accountsKey } = useLocalSearchParams()
  // Read once into state, so re-renders and fast refresh keep it after the handoff is released.
  // The accounts step stashes a fresh copy each time it moves on; this screen (and the reminder step
  // pushed on top of it, which reads it on mount) is the last to need it, so drop it once this
  // screen leaves the stack.
  const [liquidAccounts] = useState(() => peek(accountsKey) ?? [])
  useEffect(() => () => release(accountsKey), [accountsKey])
  const strings = language === 'en' ? en : es
  const t = strings.createCCScreen

  // Local ids only key the list; continue after the liquid accounts
  const nextIdAfterLiquid = (liquidAccounts[liquidAccounts.length - 1]?.id ?? 0) + 1

  const [accounts, setAccounts] = useState([{ id: nextIdAfterLiquid, name: t.bank, icon: 'credit-card-outline', amount: '', isCC: true }])
  const [editing, setEditing] = useState(null) // null | 'new' | account

  const handleChangeAmount = (id, amount) => {
    setAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, amount } : a)))
  }

  const handleDeleteAccount = (id) => {
    setAccounts((prev) => prev.filter((a) => a.id !== id))
  }

  const handleAddAccount = ({ name, icon, color = null }) => {
    setAccounts((prev) => appendAccount(prev, { name, icon, color, isCC: true }, nextIdAfterLiquid))
  }

  const handleSave = ({ name, icon, color }) => {
    if (editing === 'new') handleAddAccount({ name, icon, color })
    else setAccounts((prev) => prev.map((a) => (a.id === editing.id ? { ...a, name, icon, color } : a)))
    setEditing(null)
  }

  // The user is created on the last step (reminder), once everything is chosen.
  const goToReminder = (skipCards) => {
    haptics.medium()
    router.push({
      // Where Apple Pay payments can be captured, the optional step to set it up comes first
      pathname: captureSupported() ? '/apple-pay' : '/reminder',
      params: { userName, language, accountsKey, cardsKey: stash(skipCards ? [] : accounts) },
    })
  }

  const ccStrings = strings.createAccountsScreen

  return (
    <Screen
      contentStyle={{ gap: space.xl }}
      footer={
        <>
          <Button title={t.startBtn} icon="arrow.right" iconMd="arrow_forward" disabled={accounts.length === 0} onPress={() => goToReminder(false)} />
          <Button title={t.noCCShort} variant="plain" haptic="light" onPress={() => goToReminder(true)} />
        </>
      }
    >
      <OnboardingHeading step={t.step} title={t.titlePrefix} accent={t.titleAccent} after="?" subtitle={t.subtitle} />

      <View style={{ gap: space.m }}>
        <SplitBar label={t.total} accounts={accounts} isCC />
        <OnboardingRowList>
          {accounts.map((account) => (
            <OnboardingAccountRow
              key={account.id}
              account={account}
              isCC
              onChangeAmount={handleChangeAmount}
              onEdit={setEditing}
              onDelete={handleDeleteAccount}
              deleteLabel={ccStrings.deleteBtn}
              editHint={ccStrings.editCardTitle}
            />
          ))}
        </OnboardingRowList>
        {accounts.length > 0 ? (
          <Text variant="footnote" color="tertiaryLabel">
            {t.swipeHint}
          </Text>
        ) : null}
      </View>

      <QuickAddChips
        label={ccStrings.addLabel}
        suggestions={t.suggestions}
        existing={accounts}
        onAdd={handleAddAccount}
        otherLabel={ccStrings.other}
        onOther={() => setEditing('new')}
      />

      <AccountSheet
        visible={editing !== null}
        account={editing === 'new' ? null : editing}
        previewId={(accounts[accounts.length - 1]?.id ?? nextIdAfterLiquid - 1) + 1}
        onClose={() => setEditing(null)}
        onSave={handleSave}
        onDelete={(id) => {
          handleDeleteAccount(id)
          setEditing(null)
        }}
        strings={strings}
        isCC
      />
    </Screen>
  )
}

export default CreateCCScreen
